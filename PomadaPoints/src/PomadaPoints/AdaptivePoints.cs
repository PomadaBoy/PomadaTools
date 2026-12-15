using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Selection;

namespace PomadaPoints
{
    public sealed class PlaceResult
    {
        /// <summary>The PB Point instances made in this run.</summary>
        public List<ElementId> Points { get; } = new List<ElementId>();
        /// <summary>How many of them Revit had hosted on what was clicked; they were made fixed in space.</summary>
        public int Freed { get; internal set; }
    }

    /// <summary>Placing PB Points, and finding the adaptive points to project.</summary>
    public static class AdaptivePoints
    {
        /// <summary>Revit's own adaptive placement (all snaps), repeated until Esc. Points Revit hosted on a face,
        /// a level or a work plane are replaced by free points at the same spot, so they stay fixed in space.</summary>
        public static PlaceResult Place(UIDocument uidoc, FamilySymbol symbol)
        {
            Document doc = uidoc.Document;
            var before = new HashSet<ElementId>(InstancesOf(doc, symbol).Select(i => i.Id));
            try
            {
                uidoc.PromptForFamilyInstancePlacement(symbol);
            }
            catch (Autodesk.Revit.Exceptions.OperationCanceledException)
            {
                // Esc ends the placement; the points placed until then stay
            }
            var placed = InstancesOf(doc, symbol).Where(i => !before.Contains(i.Id)).ToList();
            var result = new PlaceResult();
            if (placed.Count == 0) return result;

            using (var t = new Transaction(doc, "PB Points: fixed in space"))
            {
                t.Start();
                foreach (FamilyInstance inst in placed)
                {
                    ReferencePoint rp = PlacementPoint(doc, inst);
                    if (rp != null && rp.GetPointElementReference() != null)
                    {
                        result.Points.Add(Replace(doc, inst, symbol, rp.Position).Id);
                        result.Freed++;
                    }
                    else
                    {
                        result.Points.Add(inst.Id);
                    }
                }
                t.Commit();
            }
            return result;
        }

        /// <summary>A new free PB Point at the position, in place of the old instance (its Comments, Mark and
        /// Show Planes are kept). Call inside a transaction.</summary>
        internal static FamilyInstance Replace(Document doc, FamilyInstance old, FamilySymbol symbol, XYZ position)
        {
            FamilyInstance inst = AdaptiveComponentInstanceUtils.CreateAdaptiveComponentInstance(doc, symbol);
            PlacementPoint(doc, inst).Position = position;
            foreach (BuiltInParameter bip in new[] { BuiltInParameter.ALL_MODEL_INSTANCE_COMMENTS,
                                                     BuiltInParameter.ALL_MODEL_MARK })
            {
                string value = old.get_Parameter(bip)?.AsString();
                Parameter target = inst.get_Parameter(bip);
                if (!string.IsNullOrEmpty(value) && target != null && !target.IsReadOnly) target.Set(value);
            }
            Parameter oldShow = old.LookupParameter(PointFamily.ShowPlanes);
            Parameter newShow = inst.LookupParameter(PointFamily.ShowPlanes);
            if (oldShow != null && newShow != null && !newShow.IsReadOnly) newShow.Set(oldShow.AsInteger());
            doc.Delete(old.Id);
            return inst;
        }

        internal static ReferencePoint PlacementPoint(Document doc, FamilyInstance inst)
        {
            IList<ElementId> ids = AdaptiveComponentInstanceUtils.GetInstancePlacementPointElementRefIds(inst);
            return ids.Count > 0 ? doc.GetElement(ids[0]) as ReferencePoint : null;
        }

        internal static IEnumerable<FamilyInstance> InstancesOf(Document doc, FamilySymbol symbol) =>
            new FilteredElementCollector(doc).OfClass(typeof(FamilyInstance)).Cast<FamilyInstance>()
                .Where(i => i.Symbol.Id == symbol.Id);

        /// <summary>The adaptive points in the selection: selected points, and all points (placement and shape
        /// handle points) of selected adaptive elements. Empty when there are none.</summary>
        public static IList<ElementId> SelectedPoints(UIDocument uidoc)
        {
            Document doc = uidoc.Document;
            return PointsOf(uidoc.Selection.GetElementIds().Select(id => doc.GetElement(id)));
        }

        /// <summary>Click adaptive points (or a PB Point's cross), then Finish.</summary>
        public static IList<ElementId> PickPoints(UIDocument uidoc)
        {
            Document doc = uidoc.Document;
            IList<Reference> refs = uidoc.Selection.PickObjects(
                ObjectType.Element, new PointFilter(), "Click the adaptive points to project, then Finish");
            return PointsOf(refs.Select(r => doc.GetElement(r)));
        }

        static List<ElementId> PointsOf(IEnumerable<Element> elements)
        {
            var points = new List<ElementId>();
            var seen = new HashSet<ElementId>();
            foreach (Element e in elements)
            {
                IEnumerable<ElementId> ids;
                if (e is ReferencePoint)
                    ids = new[] { e.Id };
                else if (e is FamilyInstance fi && AdaptiveComponentInstanceUtils.IsAdaptiveComponentInstance(fi))
                    ids = AdaptiveComponentInstanceUtils.GetInstancePlacementPointElementRefIds(fi)
                        .Concat(AdaptiveComponentInstanceUtils.GetInstanceShapeHandlePointElementRefIds(fi));
                else
                    continue;
                foreach (ElementId id in ids)
                    if (seen.Add(id)) points.Add(id);
            }
            return points;
        }

        /// <summary>Only adaptive points can be picked - and PB Points by their cross, since their point is small.</summary>
        sealed class PointFilter : ISelectionFilter
        {
            public bool AllowElement(Element e) => e is ReferencePoint || PointFamily.IsPointInstance(e);
            public bool AllowReference(Reference reference, XYZ position) => false;
        }
    }
}
