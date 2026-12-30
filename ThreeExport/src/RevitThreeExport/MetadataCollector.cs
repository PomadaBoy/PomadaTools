using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.Architecture;
using Autodesk.Revit.DB.Structure;
using RevitThreeExport.Core;

namespace RevitThreeExport
{
    /// <summary>
    /// Element metadata in the prototype's format (revit_export.py: pval, params_of,
    /// type_names). Keys: id, uniqueId, category, family, type, level, mark, comments,
    /// volume_m3 (<see cref="ElementVolume"/>), materials, materialVolumes (<see cref="MaterialVolumes"/>, when they say more
    /// than materials), params, paramNumbers, typeRef, and link / linkInstanceId for elements
    /// from linked models. paramNumbers: the unrounded value of each number
    /// parameter, in the unit its display text uses (params has "86 m²", paramNumbers
    /// 86.3712), so quantity totals match Revit's schedules. typeRef names the element's type
    /// in <see cref="Types"/> (the root node's "types"), which holds each type's parameters
    /// once: { params, numbers }.
    /// </summary>
    internal sealed class MetadataCollector
    {
        private const double Ft3 = 0.3048 * 0.3048 * 0.3048;
        public const string NoCategory = "(No category)";

        private readonly View3D _view;
        private readonly bool _typeParams;
        private readonly Options _hostOptions;
        private readonly Options _linkOptions;
        private readonly Dictionary<string, JsonObject[]> _typeCache = new Dictionary<string, JsonObject[]>();
        /// <summary>Types the elements refer to, by typeRef: { params, numbers }.</summary>
        private readonly JsonObject _types = new JsonObject();
        private readonly Dictionary<string, string[]> _typeNames = new Dictionary<string, string[]>();
        private readonly Dictionary<long, bool> _styleHidden = new Dictionary<long, bool>();

        public MetadataCollector(View3D view, bool includeTypeParameters)
        {
            _view = view;
            _typeParams = includeTypeParameters;
            _hostOptions = new Options { View = view, ComputeReferences = false, IncludeNonVisibleObjects = false };
            _linkOptions = new Options { DetailLevel = view.DetailLevel, ComputeReferences = false, IncludeNonVisibleObjects = false };
        }

        public static string CategoryOf(Element e)
        {
            try
            {
                var name = e?.Category?.Name;
                return string.IsNullOrEmpty(name) ? NoCategory : name;
            }
            catch { return NoCategory; }
        }

        public JsonObject Collect(ElementRecord rec, IList<GlbMaterial> materials)
        {
            var doc = rec.Frame.Doc;
            var e = rec.Element;
            var names = TypeNames(doc, e);
            var numbers = new JsonObject();
            var ps = ParamsOf(doc, e, numbers);
            var typeRef = _typeParams ? TypeRef(rec) : null;
            var bar = BarVolume(e);
            var volume = ElementVolume.Of(bar, () => SolidsOf(rec), () => ComputedVolume(e)) * Ft3;
            var drawn = rec.ByMaterial.Keys
                .Select(i => i >= 0 && i < materials.Count ? materials[i] : new GlbMaterial())
                .OrderBy(m => m.RevitMaterialId)
                .Select(m => m.Name ?? MaterialVolumes.None).ToList();
            var o = new JsonObject
            {
                { "id", rec.IdValue },
                { "uniqueId", Safe(() => e?.UniqueId) },
                { "category", CategoryOf(e) },
                { "family", names[0] },
                { "type", names[1] },
                { "level", LevelName(doc, e) },
                { "mark", Bip(doc, e, BuiltInParameter.ALL_MODEL_MARK) },
                { "comments", Bip(doc, e, BuiltInParameter.ALL_MODEL_INSTANCE_COMMENTS) },
                { "volume_m3", Math.Round(volume, 9) },
                { "materials", drawn },
                { "params", ps },
                { "paramNumbers", numbers },
            };
            // (a bar's would be those of its solids, which are not its volume)
            var each = bar > 0 ? null : MaterialVolumes.Of(VolumesIn(doc, e, drawn.Count), drawn, volume);
            if (each != null) o["materialVolumes"] = each;
            if (typeRef != null) o["typeRef"] = typeRef;
            if (rec.Frame.IsLink)
            {
                o["link"] = rec.Frame.LinkName;
                o["linkInstanceId"] = rec.Frame.LinkInstanceId;
            }
            return o;
        }

        private static string Safe(Func<string> f)
        {
            try { return f(); } catch { return null; }
        }

        private string[] TypeNames(Document doc, Element e)
        {
            var empty = new[] { "", "" };
            if (e == null) return empty;
            ElementId typeId;
            try { typeId = e.GetTypeId(); } catch { return empty; }
            var key = doc.GetHashCode() + ":" + Ids.Of(typeId);
            if (_typeNames.TryGetValue(key, out var cached)) return cached;
            var result = empty;
            try
            {
                var t = doc.GetElement(typeId);
                if (t != null)
                {
                    var fam = (t as ElementType)?.FamilyName ?? "";
                    var tn = t.get_Parameter(BuiltInParameter.SYMBOL_NAME_PARAM)?.AsString();
                    if (string.IsNullOrEmpty(tn)) tn = t.get_Parameter(BuiltInParameter.ALL_MODEL_TYPE_NAME)?.AsString();
                    result = new[] { fam, tn ?? "" };
                }
            }
            catch { result = empty; }
            _typeNames[key] = result;
            return result;
        }

        /// <summary>
        /// The element's level; of a beam its Reference Level, of a stair its Base Level, which their
        /// LevelId does not say, and of a stair's run or landing its stair's. Null when Revit has none.
        /// By built-in parameter: the names shown are in Revit's own language.
        /// </summary>
        private static string LevelName(Document doc, Element e)
        {
            if (e == null) return null;
            return NameOfLevel(doc, () => e.LevelId)
                ?? NameOfLevel(doc, () => e.get_Parameter(BuiltInParameter.INSTANCE_REFERENCE_LEVEL_PARAM)?.AsElementId())
                ?? NameOfLevel(doc, () => (StairsOf(e) ?? e).get_Parameter(BuiltInParameter.STAIRS_BASE_LEVEL_PARAM)?.AsElementId());
        }

        /// <summary>The stair a run or a landing belongs to; null for anything else.</summary>
        private static Element StairsOf(Element e)
        {
            return (e as StairsRun)?.GetStairs() ?? (e as StairsLanding)?.GetStairs();
        }

        private static string NameOfLevel(Document doc, Func<ElementId> of)
        {
            try
            {
                var id = of();
                if (id == null || Ids.Of(id) <= 0) return null;
                var name = doc.GetElement(id)?.Name;
                return string.IsNullOrEmpty(name) ? null : name;
            }
            catch { return null; }
        }

        private static string Bip(Document doc, Element e, BuiltInParameter bip)
        {
            try
            {
                var p = e?.get_Parameter(bip);
                return p != null ? Pval(doc, p) : null;
            }
            catch { return null; }
        }

        /// <summary>A parameter as display text, like the prototype's pval.</summary>
        public static string Pval(Document doc, Parameter p)
        {
            try
            {
                if (!p.HasValue) return null;
                var st = p.StorageType;
                if (st == StorageType.String) return p.AsString();
                if (st == StorageType.ElementId)
                {
                    var s = p.AsValueString();
                    if (!string.IsNullOrEmpty(s)) return s;
                    var r = p.AsElementId();
                    if (Ids.Of(r) > 0)
                    {
                        var el = doc.GetElement(r);
                        if (el != null)
                        {
                            var n = Safe(() => el.Name);
                            return string.IsNullOrEmpty(n) ? Ids.Of(r).ToString(CultureInfo.InvariantCulture) : n;
                        }
                    }
                    return null;
                }
                var v = p.AsValueString();
                if (!string.IsNullOrEmpty(v)) return v;
                if (st == StorageType.Integer) return p.AsInteger().ToString(CultureInfo.InvariantCulture);
                if (st == StorageType.Double) return PyFloat(p.AsDouble());
            }
            catch { return null; }
            return null;
        }

        /// <summary>A double as Python 2's str() writes it (12 significant digits).</summary>
        private static string PyFloat(double d)
        {
            var s = d.ToString("G12", CultureInfo.InvariantCulture);
            if (s.IndexOf('.') < 0 && s.IndexOf('E') < 0 && !double.IsNaN(d) && !double.IsInfinity(d)) s += ".0";
            return s.Replace("E+", "e+").Replace("E-", "e-");
        }

        /// <summary>
        /// Every parameter with a value, as display text. numbers (optional) gets the exact
        /// value of each number parameter, in its display unit.
        /// </summary>
        public static JsonObject ParamsOf(Document doc, Element el, JsonObject numbers = null)
        {
            var o = new JsonObject();
            if (el == null) return o;
            ParameterSet set;
            try { set = el.Parameters; } catch { return o; }
            foreach (Parameter p in set)
            {
                string name;
                try { name = p.Definition?.Name; } catch { continue; }
                if (string.IsNullOrEmpty(name)) continue;
                var v = Pval(doc, p);
                if (string.IsNullOrEmpty(v)) continue;
                o[name] = v;
                if (numbers != null)
                {
                    var n = Number(p);
                    if (n.HasValue) numbers[name] = n.Value;
                    else if (numbers.ContainsKey(name)) numbers[name] = null;   // the text is now another parameter's
                }
            }
            return o;
        }

        /// <summary>
        /// The value of a number (Double) parameter, unrounded, in the unit Revit displays it
        /// in (m², cm³, mm ...); null for text, Yes/No, integer and element parameters.
        /// </summary>
        public static double? Number(Parameter p)
        {
            try
            {
                if (!p.HasValue || p.StorageType != StorageType.Double) return null;
                var v = p.AsDouble();
                ForgeTypeId unit = null;
                try { unit = p.GetUnitTypeId(); } catch { unit = null; }   // not a measurable spec: no unit
                if (unit != null && !unit.Empty()) v = UnitUtils.ConvertFromInternalUnits(v, unit);
                if (double.IsNaN(v) || double.IsInfinity(v)) return null;
                return RoundSignificant(v, 10);
            }
            catch { return null; }
        }

        /// <summary>v with at most <paramref name="digits"/> significant digits (no float noise like 7200.0000000001).</summary>
        internal static double RoundSignificant(double v, int digits)
        {
            if (v == 0) return 0;
            var scale = Math.Pow(10, digits - 1 - (int)Math.Floor(Math.Log10(Math.Abs(v))));
            return scale > 1e15 ? v : Math.Round(v * scale) / scale;
        }

        /// <summary>The types the collected elements refer to, by typeRef: { params, numbers }.</summary>
        public JsonObject Types => _types;

        /// <summary>
        /// The element's type as a key into <see cref="Types"/> (its id; for a linked model's
        /// element, the link's key and the id), adding the type there the first time.
        /// </summary>
        private string TypeRef(ElementRecord rec)
        {
            var e = rec.Element;
            if (e == null) return null;
            ElementId typeId;
            try { typeId = e.GetTypeId(); } catch { return null; }
            if (Ids.Of(typeId) < 0) return null;
            var key = (rec.Frame.IsLink ? rec.Frame.Key + ":" : "") + Ids.Of(typeId).ToString(System.Globalization.CultureInfo.InvariantCulture);
            if (!_types.ContainsKey(key))
            {
                var tp = TypeParams(rec.Frame.Doc, e);
                _types[key] = new JsonObject { { "params", tp[0] }, { "numbers", tp[1] } };
            }
            return key;
        }

        /// <summary>The type's parameters: [display text, exact numbers].</summary>
        private JsonObject[] TypeParams(Document doc, Element e)
        {
            var none = new[] { new JsonObject(), new JsonObject() };
            if (e == null) return none;
            ElementId typeId;
            try { typeId = e.GetTypeId(); } catch { return none; }
            if (Ids.Of(typeId) < 0) return none;
            var key = doc.GetHashCode() + ":" + Ids.Of(typeId);
            if (!_typeCache.TryGetValue(key, out var o))
            {
                var numbers = new JsonObject();
                o = new[] { ParamsOf(doc, doc.GetElement(typeId), numbers), numbers };
                _typeCache[key] = o;
            }
            return o;
        }

        /// <summary>What the element's solids add up to, as the prototype summed them, in cubic feet.</summary>
        private double SolidsOf(ElementRecord rec)
        {
            try
            {
                var geo = rec.Element?.get_Geometry(rec.Frame.IsLink ? _linkOptions : _hostOptions);
                return geo != null ? SolidVolume(geo, !rec.Frame.IsLink, 0) : 0;
            }
            catch { return 0; }
        }

        /// <summary>Revit's Volume parameter, in cubic feet; 0 without one.</summary>
        private static double ComputedVolume(Element e) => Parameter(e, BuiltInParameter.HOST_VOLUME_COMPUTED) ?? 0;

        /// <summary>
        /// Revit's Reinforcement Volume of a bar, a set of bars, a bar of an area or path
        /// reinforcement, or a container of them, in cubic feet; null for any other element.
        /// (A fabric sheet has none, only a mass: its wires are drawn as thick as they are.)
        /// </summary>
        private static double? BarVolume(Element e)
        {
            if (!(e is Rebar || e is RebarInSystem || e is RebarContainer)) return null;
            var said = Parameter(e, BuiltInParameter.REINFORCEMENT_VOLUME);
            if (said > 0) return said;
            try
            {
                if (e is Rebar set) return set.Volume;
                if (e is RebarInSystem bar) return bar.Volume;
                return ((RebarContainer)e).Sum(item => item.Volume);
            }
            catch { return null; }
        }

        private static double? Parameter(Element e, BuiltInParameter bip)
        {
            try
            {
                var p = e?.get_Parameter(bip);
                return p != null && p.HasValue ? p.AsDouble() : (double?)null;
            }
            catch { return null; }
        }

        /// <summary>
        /// Each material's name and volume in the element, m³, by its solids or its layers.
        /// Asked only where the faces drawn can't tell: several materials, or an element with
        /// layers (a wall, a floor, a roof, a ceiling).
        /// </summary>
        private static List<KeyValuePair<string, double>> VolumesIn(Document doc, Element e, int drawn)
        {
            var list = new List<KeyValuePair<string, double>>();
            if (e == null || (drawn < 2 && !(e is HostObject))) return list;
            try
            {
                foreach (var id in e.GetMaterialIds(false))
                {
                    var name = (doc.GetElement(id) as Material)?.Name;
                    list.Add(new KeyValuePair<string, double>(name, e.GetMaterialVolume(id) * Ft3));
                }
            }
            catch { list.Clear(); }   // a category without material quantities
            return list;
        }

        private double SolidVolume(GeometryElement geo, bool checkStyles, int depth)
        {
            double vol = 0;
            if (depth > 20) return 0;
            foreach (var o in geo)
            {
                if (o is GeometryInstance gi)
                {
                    if (checkStyles && StyleHidden(o)) continue;
                    var inner = gi.GetInstanceGeometry();
                    if (inner != null) vol += SolidVolume(inner, checkStyles, depth + 1);
                }
                else if (o is Solid s)
                {
                    if (s.Faces.Size == 0 || (checkStyles && StyleHidden(o))) continue;
                    try { vol += s.Volume; } catch { /* open solid */ }
                }
            }
            return vol;
        }

        /// <summary>True if the geometry's subcategory is switched off in the view.</summary>
        private bool StyleHidden(GeometryObject g)
        {
            try
            {
                var gsid = g.GraphicsStyleId;
                var key = Ids.Of(gsid);
                if (key < 0) return false;
                if (_styleHidden.TryGetValue(key, out var hidden)) return hidden;
                hidden = false;
                var gs = _view.Document.GetElement(gsid) as GraphicsStyle;
                var cat = gs?.GraphicsStyleCategory;
                if (cat != null)
                {
                    try { hidden = _view.GetCategoryHidden(cat.Id); } catch { hidden = false; }
                }
                _styleHidden[key] = hidden;
                return hidden;
            }
            catch { return false; }
        }
    }
}
