using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;

namespace PomadaPoints
{
    public sealed class ProjectResult
    {
        /// <summary>Points now on a surface. A PB Point that had to be replaced is listed by its new point.</summary>
        public List<ElementId> Moved { get; } = new List<ElementId>();
        /// <summary>Points already on a surface (closer than 0.01 mm).</summary>
        public List<ElementId> AlreadyOn { get; } = new List<ElementId>();
        /// <summary>Points with no picked surface above, below or (perpendicular) in front of them.</summary>
        public List<ElementId> Missed { get; } = new List<ElementId>();
        /// <summary>Points hosted on another element (a face, a level...): Revit does not let them be moved.</summary>
        public List<ElementId> Hosted { get; } = new List<ElementId>();
        /// <summary>The longest move, in millimetres.</summary>
        public double LongestMoveMm { get; internal set; }
    }

    public static class Projection
    {
        const double Same = 0.01 / 304.8;               // 0.01 mm

        /// <summary>Where the point lands: vertically on the highest of the surfaces straight above or below it,
        /// or perpendicular on the nearest one. Null when no surface is there.</summary>
        public static XYZ Target(XYZ p, IList<Surface> surfaces, bool vertical)
        {
            XYZ best = null;
            double bestDistance = double.MaxValue;
            foreach (Surface s in surfaces)
            {
                if (vertical)
                {
                    XYZ q = s.Vertical(p);
                    if (q != null && (best == null || q.Z > best.Z)) best = q;
                }
                else
                {
                    XYZ q = s.Nearest(p, out double d);
                    if (q != null && d < bestDistance) { best = q; bestDistance = d; }
                }
            }
            return best;
        }

        /// <summary>Moves the points onto the surfaces, in one transaction (one Undo).</summary>
        public static ProjectResult Project(Document doc, IList<ElementId> pointIds, IList<Surface> surfaces,
                                            bool vertical)
        {
            var result = new ProjectResult();
            Dictionary<ElementId, FamilyInstance> pbOwners = null;    // only looked up when needed
            using (var t = new Transaction(doc, "PB Points: project onto surfaces"))
            {
                t.Start();
                foreach (ElementId id in pointIds)
                {
                    if (!(doc.GetElement(id) is ReferencePoint rp)) continue;
                    XYZ p = rp.Position;
                    XYZ target = Target(p, surfaces, vertical);
                    if (target == null) { result.Missed.Add(id); continue; }
                    double move = p.DistanceTo(target);
                    if (move < Same) { result.AlreadyOn.Add(id); continue; }

                    ElementId moved = null;
                    if (rp.GetPointElementReference() == null)
                    {
                        rp.Position = target;
                        moved = id;
                    }
                    else
                    {
                        pbOwners = pbOwners ?? PbPointOwners(doc);
                        if (pbOwners.TryGetValue(id, out FamilyInstance owner))
                        {
                            // a PB Point Revit had hosted (placed by hand): a free one in its place
                            FamilyInstance copy = AdaptivePoints.Replace(doc, owner, owner.Symbol, target);
                            moved = AdaptivePoints.PlacementPoint(doc, copy).Id;
                        }
                        else if (TryFree(rp, target))
                        {
                            moved = id;
                        }
                    }
                    if (moved == null) { result.Hosted.Add(id); continue; }
                    result.Moved.Add(moved);
                    result.LongestMoveMm = Math.Max(result.LongestMoveMm, move * 304.8);
                }
                t.Commit();
            }
            return result;
        }

        /// <summary>Unhosts a point of another adaptive element and moves it, if Revit allows that.</summary>
        static bool TryFree(ReferencePoint rp, XYZ target)
        {
            using (var st = new SubTransaction(rp.Document))
            {
                st.Start();
                try
                {
                    rp.SetPointElementReference(null);
                    rp.Position = target;
                    st.Commit();
                    return true;
                }
                catch (Exception)
                {
                    st.RollBack();
                    return false;
                }
            }
        }

        static Dictionary<ElementId, FamilyInstance> PbPointOwners(Document doc)
        {
            var owners = new Dictionary<ElementId, FamilyInstance>();
            foreach (FamilyInstance fi in new FilteredElementCollector(doc).OfClass(typeof(FamilyInstance))
                         .Cast<FamilyInstance>().Where(PointFamily.IsPointInstance))
            {
                ReferencePoint rp = AdaptivePoints.PlacementPoint(doc, fi);
                if (rp != null) owners[rp.Id] = fi;
            }
            return owners;
        }
    }
}
