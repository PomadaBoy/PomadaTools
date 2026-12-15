using System.IO;
using System.Linq;
using Autodesk.Revit.DB;

namespace PomadaPoints
{
    /// <summary>
    /// The one-point adaptive family "PB Point": an adaptive placement point that keeps the global axes, with
    /// - a small 3D cross of model lines on the subcategory "PB Point", so the point can be seen in every view;
    /// - the point's three planes as small transparent surfaces (subcategory "PB Point Planes"), like an adaptive
    ///   point's planes in the family editor, switched with the instance parameter "Show Planes".
    /// The type parameter "PB Point Version" tells an older loaded family from the current one.
    /// </summary>
    public static class PointFamily
    {
        public const string FamilyName = "PB Point";
        public const string CrossSubcategory = "PB Point";
        public const string PlanesSubcategory = "PB Point Planes";
        public const string ShowPlanes = "Show Planes";
        public const string VersionParameter = "PB Point Version";
        public const int Version = 2;                  // 1: cross only; 2: + planes
        const double CrossHalf = 100.0 / 304.8;       // the cross reaches 100 mm from the point each way
        const double PlaneHalf = 150.0 / 304.8;       // the planes are 300 x 300 mm

        public static Family Find(Document doc) =>
            new FilteredElementCollector(doc).OfClass(typeof(Family)).Cast<Family>()
                .FirstOrDefault(f => f.Name == FamilyName);

        public static bool IsPointInstance(Element e) =>
            e is FamilyInstance fi && fi.Symbol?.Family?.Name == FamilyName;

        /// <summary>True when the project has the family in the current version (else build it again).</summary>
        public static bool IsCurrent(Document doc)
        {
            Family family = Find(doc);
            if (family == null) return false;
            var symbol = doc.GetElement(family.GetFamilySymbolIds().First()) as FamilySymbol;
            Parameter p = symbol?.LookupParameter(VersionParameter);
            return p != null && p.AsInteger() >= Version;
        }

        /// <summary>The family's type, activated; null when the family is not in the project yet.</summary>
        public static FamilySymbol Symbol(Document doc)
        {
            Family family = Find(doc);
            if (family == null) return null;
            var symbol = (FamilySymbol)doc.GetElement(family.GetFamilySymbolIds().First());
            if (!symbol.IsActive)
            {
                using (var t = new Transaction(doc, "PB Point: activate"))
                {
                    t.Start();
                    symbol.Activate();
                    t.Commit();
                }
            }
            return symbol;
        }

        /// <summary>Builds the family from Revit's "Generic Model Adaptive" template and loads it; an older PB Point
        /// in the project is replaced, and its points get the planes.</summary>
        public static Family Build(Document doc, string templatePath)
        {
            Document fam = doc.Application.NewFamilyDocument(templatePath);
            try
            {
                using (var t = new Transaction(fam, FamilyName))
                {
                    t.Start();
                    ReferencePoint point = fam.FamilyCreate.NewReferencePoint(XYZ.Zero);
                    AdaptiveComponentFamilyUtils.MakeAdaptivePoint(fam, point.Id, AdaptivePointType.PlacementPoint);
                    AdaptiveComponentFamilyUtils.SetPointOrientationType(
                        fam, point.Id, AdaptivePointOrientationType.ToGlobalXYZ);
                    fam.Regenerate();

                    Reference xy = point.GetCoordinatePlaneReferenceXY();
                    Reference xz = point.GetCoordinatePlaneReferenceXZ();
                    Reference yz = point.GetCoordinatePlaneReferenceYZ();

                    GraphicsStyle cross = Subcategory(fam, CrossSubcategory, new Color(255, 80, 0), null)
                        .GetGraphicsStyle(GraphicsStyleType.Projection);
                    double h = CrossHalf;
                    Line(fam, cross, Point(fam, xy, -h, 0, 0), Point(fam, xy, h, 0, 0));
                    Line(fam, cross, Point(fam, xy, 0, -h, 0), Point(fam, xy, 0, h, 0));
                    Line(fam, cross, Point(fam, xz, 0, 0, -h), Point(fam, xz, 0, 0, h));

                    FamilyManager fm = fam.FamilyManager;
                    if (fm.CurrentType == null) fm.NewType(FamilyName);
                    FamilyParameter show = AddYesNo(fm, ShowPlanes);
                    fm.Set(show, 1);
                    FamilyParameter version = AddVersion(fm);
                    fm.Set(version, Version);

                    Category planes = Subcategory(fam, PlanesSubcategory, new Color(80, 170, 255), PlaneMaterial(fam));
                    double s = PlaneHalf;
                    Plane(fam, planes, show, xy, (-s, -s, 0), (s, -s, 0), (s, s, 0), (-s, s, 0));
                    Plane(fam, planes, show, xz, (-s, 0, -s), (s, 0, -s), (s, 0, s), (-s, 0, s));
                    Plane(fam, planes, show, yz, (0, -s, -s), (0, s, -s), (0, s, s), (0, -s, s));
                    t.Commit();
                }
                string path = Path.Combine(Path.GetTempPath(), FamilyName + ".rfa");
                fam.SaveAs(path, new SaveAsOptions { OverwriteExistingFile = true });
                return fam.LoadFamily(doc, new Overwrite());
            }
            finally
            {
                fam.Close(false);
            }
        }

        static Category Subcategory(Document fam, string name, Color color, Material material)
        {
            Category parent = fam.OwnerFamily.FamilyCategory;
            Category sub = parent.SubCategories.Cast<Category>().FirstOrDefault(c => c.Name == name)
                           ?? fam.Settings.Categories.NewSubcategory(parent, name);
            sub.LineColor = color;
            sub.SetLineWeight(3, GraphicsStyleType.Projection);
            if (material != null) sub.Material = material;
            return sub;
        }

        static Material PlaneMaterial(Document fam)
        {
            var material = (Material)fam.GetElement(Material.Create(fam, PlanesSubcategory));
            material.Color = new Color(80, 170, 255);
            material.Transparency = 70;
            return material;
        }

        /// <summary>A hidden point on one of the adaptive point's planes, so it moves with the adaptive point.</summary>
        static ReferencePoint Point(Document fam, Reference plane, double x, double y, double z)
        {
            PointOnPlane on = PointOnPlane.NewPointOnPlane(fam, plane, new XYZ(x, y, z), XYZ.BasisX);
            ReferencePoint rp = fam.FamilyCreate.NewReferencePoint(on);
            rp.Visible = false;
            return rp;
        }

        static CurveByPoints Line(Document fam, GraphicsStyle style, ReferencePoint a, ReferencePoint b)
        {
            var ends = new ReferencePointArray();
            ends.Append(a);
            ends.Append(b);
            CurveByPoints line = fam.FamilyCreate.NewCurveByPoints(ends);
            line.IsReferenceLine = false;
            if (style != null) line.Subcategory = style;
            return line;
        }

        /// <summary>A square surface on one of the point's planes, shown when "Show Planes" is on.</summary>
        static void Plane(Document fam, Category subcategory, FamilyParameter show, Reference plane,
                          params (double x, double y, double z)[] corners)
        {
            ReferencePoint[] pts = corners.Select(c => Point(fam, plane, c.x, c.y, c.z)).ToArray();
            var profile = new ReferenceArray();
            for (int i = 0; i < pts.Length; i++)
                profile.Append(Line(fam, null, pts[i], pts[(i + 1) % pts.Length]).GeometryCurve.Reference);
            // isSolid true: one closed planar loop becomes a surface form. False would make a void, which has
            // no Visible, Subcategory or Material parameter ("This parameter cannot be associated").
            Form form = fam.FamilyCreate.NewFormByCap(true, profile);
            form.Subcategory = subcategory;
            fam.FamilyManager.AssociateElementParameterToFamilyParameter(
                form.get_Parameter(BuiltInParameter.IS_VISIBLE_PARAM), show);
        }

#if REVIT2025_OR_GREATER
        static FamilyParameter AddYesNo(FamilyManager fm, string name) =>
            fm.AddParameter(name, GroupTypeId.Graphics, SpecTypeId.Boolean.YesNo, true);

        static FamilyParameter AddVersion(FamilyManager fm) =>
            fm.AddParameter(VersionParameter, GroupTypeId.IdentityData, SpecTypeId.Int.Integer, false);
#else
        static FamilyParameter AddYesNo(FamilyManager fm, string name) =>
            fm.AddParameter(name, BuiltInParameterGroup.PG_GRAPHICS, ParameterType.YesNo, true);

        static FamilyParameter AddVersion(FamilyManager fm) =>
            fm.AddParameter(VersionParameter, BuiltInParameterGroup.PG_IDENTITY_DATA, ParameterType.Integer, false);
#endif

        /// <summary>Reloading replaces the older PB Point in the project.</summary>
        sealed class Overwrite : IFamilyLoadOptions
        {
            public bool OnFamilyFound(bool familyInUse, out bool overwriteParameterValues)
            {
                overwriteParameterValues = true;
                return true;
            }

            public bool OnSharedFamilyFound(Family sharedFamily, bool familyInUse, out FamilySource source,
                                            out bool overwriteParameterValues)
            {
                source = FamilySource.Family;
                overwriteParameterValues = true;
                return true;
            }
        }
    }
}
