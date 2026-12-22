using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;
using Autodesk.Revit.Exceptions;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Selection;

namespace PomadaAlignments
{
    /// <summary>Reads the lines of a linked (or imported) DWG in project coordinates, and the user's clicks on them.</summary>
    public static class Dwg
    {
        const double JoinTolerance = 10 * Piece.Mm;       // pieces whose ends are closer than this are connected
        const double Exact = 0.01 * Piece.Mm;             // how close the points of other curves are to the curve

        public static List<ImportInstance> Drawings(Document doc) =>
            new FilteredElementCollector(doc).OfClass(typeof(ImportInstance)).Cast<ImportInstance>().ToList();

        /// <summary>Every line and curve of the DWG, also inside blocks. Text, hatches, solids and meshes are left out.</summary>
        public static List<Piece> Read(Document doc, ImportInstance dwg)
        {
            var options = new Options();
            if (dwg.ViewSpecific) options.View = doc.GetElement(dwg.OwnerViewId) as View;
            var pieces = new List<Piece>();
            var layers = new Dictionary<ElementId, string>();
            GeometryElement geometry = dwg.get_Geometry(options);
            if (geometry != null) Walk(doc, geometry, pieces, layers);
            return pieces;
        }

        static void Walk(Document doc, GeometryElement geometry, List<Piece> pieces, Dictionary<ElementId, string> layers)
        {
            foreach (GeometryObject g in geometry)
            {
                if (g is GeometryInstance block) { Walk(doc, block.GetInstanceGeometry(), pieces, layers); continue; }
                if (!(g is Curve || g is PolyLine)) continue;
                if (!layers.TryGetValue(g.GraphicsStyleId, out string layer))
                    layers[g.GraphicsStyleId] = layer = LayerOf(doc, g);
                foreach (Piece p in g is PolyLine poly ? FromPolyLine(poly) : FromCurve((Curve)g))
                {
                    if (p.Length < AlignmentPath.Shortest) continue;
                    p.Layer = layer;
                    pieces.Add(p);
                }
            }
        }

        static string LayerOf(Document doc, GeometryObject g) =>
            (doc.GetElement(g.GraphicsStyleId) as GraphicsStyle)?.GraphicsStyleCategory?.Name ?? "(no layer)";

        static P3 P(XYZ p) => new P3(p.X, p.Y, p.Z);

        static IEnumerable<Piece> FromPolyLine(PolyLine poly)
        {
            var pts = new List<P3>();
            foreach (XYZ p in poly.GetCoordinates())
                if (pts.Count == 0 || pts[pts.Count - 1].To(P(p)) > AlignmentPath.Shortest) pts.Add(P(p));
            for (int i = 1; i < pts.Count; i++) yield return new LinePiece(pts[i - 1], pts[i]);
        }

        static IEnumerable<Piece> FromCurve(Curve c)
        {
            if (c is Line && c.IsBound)
            {
                yield return new LinePiece(P(c.GetEndPoint(0)), P(c.GetEndPoint(1)));
                yield break;
            }
            if (!c.IsBound)
            {
                if (!c.IsCyclic) yield break;             // an endless construction line
                if (!(c is Arc))
                {
                    c = c.Clone();
                    c.MakeBound(0, c.Period);
                }
            }
            if (c is Arc a && Math.Abs(a.Normal.Z) > 1 - 1e-9)
            {
                XYZ from = a.IsBound ? a.GetEndPoint(0) - a.Center : XYZ.BasisX;
                double sweep = (a.IsBound ? a.Length / a.Radius : 2 * Math.PI) * Math.Sign(a.Normal.Z);
                yield return new ArcPiece(a.Center.X, a.Center.Y, a.Radius, Math.Atan2(from.Y, from.X), sweep,
                                          a.Center.Z, a.Center.Z);
                yield break;
            }
            if (!c.IsBound) { c = c.Clone(); c.MakeBound(0, c.Period); }
            yield return new PointsPiece(Points(c));
        }

        static List<P3> Points(Curve c)
        {
            double a = c.GetEndParameter(0), b = c.GetEndParameter(1);
            List<P3> At(int n) => Enumerable.Range(0, n + 1).Select(i => P(c.Evaluate(a + (b - a) * i / n, false))).ToList();
            List<P3> pts = At(16);
            for (int n = 32; n <= 8192; n *= 2)
            {
                List<P3> finer = At(n);
                double off = 0;
                for (int i = 0; i + 1 < pts.Count; i++) off = Math.Max(off, finer[2 * i + 1].ToSegment(pts[i], pts[i + 1]));
                pts = finer;                              // chords half as long are four times closer
                if (off / 4 < Exact) break;
            }
            return pts;
        }

        /// <summary>The layers that hold lines, with the number of lines on each: "name\tcount", by name.</summary>
        public static List<string> Layers(IList<Piece> pieces) =>
            pieces.GroupBy(p => p.Layer).OrderBy(g => g.Key, StringComparer.CurrentCultureIgnoreCase)
                  .Select(g => g.Key + "\t" + g.Count()).ToList();

        /// <summary>The lines on the layers, connected into paths.</summary>
        public static List<AlignmentPath> OnLayers(IList<Piece> pieces, IList<string> layers)
        {
            var wanted = new HashSet<string>(layers);
            return new Chains(pieces.Where(p => wanted.Contains(p.Layer)).ToList(), JoinTolerance).All();
        }

        // ---------------- clicks ----------------

        /// <summary>The user clicks a DWG. Throws OperationCanceledException on Esc.</summary>
        public static ImportInstance ClickDrawing(UIDocument uidoc, string prompt) =>
            (ImportInstance)uidoc.Document.GetElement(
                uidoc.Selection.PickObject(ObjectType.Element, new DwgFilter(), prompt));

        /// <summary>
        /// The user clicks a line of a DWG; returns it with everything connected to it on its layer. The path
        /// starts at the end nearer to the click. Null when there is no line at the click (text, a hatch).
        /// </summary>
        public static AlignmentPath ClickAlignment(UIDocument uidoc, string prompt)
        {
            Document doc = uidoc.Document;
            Reference r = uidoc.Selection.PickObject(ObjectType.PointOnElement, new DwgFilter(), prompt);
            var dwg = (ImportInstance)doc.GetElement(r);
            GeometryObject clicked = dwg.GetGeometryObjectFromReference(r);
            return PathAt(Read(doc, dwg), P(r.GlobalPoint), clicked == null ? null : LayerOf(doc, clicked));
        }

        /// <summary>The path through the line at p (at most 100 mm away). The layer is that of the clicked line, if known:
        /// a line on it goes before any closer one.</summary>
        public static AlignmentPath PathAt(IList<Piece> pieces, P3 p, string layer)
        {
            const double close = 5 * Piece.Mm;
            int best = -1;
            (int, double, double) rank = default;
            for (int i = 0; i < pieces.Count; i++)
            {
                P3 q = pieces[i].At(pieces[i].Nearest(p));
                double plan = q.ToXY(p);
                if (plan > 100 * Piece.Mm) continue;
                // the layer, then the closest in plan (in steps, so that lines on top of each other are equal), then in 3D
                var r = (pieces[i].Layer == layer ? 0 : 1, Math.Floor(plan / close), q.To(p));
                if (best >= 0 && r.CompareTo(rank) >= 0) continue;
                best = i;
                rank = r;
            }
            if (best < 0) return null;
            AlignmentPath path = new Chains(pieces, JoinTolerance).Follow(best);
            return path.Nearest(p) > path.Length / 2 ? path.Reversed() : path;
        }

        /// <summary>
        /// The user clicks a place along the path: any point in a plan view, with snaps (e.g. where a pier's axis
        /// crosses it), or a point on the DWG in other views. Returns its station, or -1 on Esc.
        /// </summary>
        public static double ClickStation(UIDocument uidoc, AlignmentPath path, string prompt)
        {
            try
            {
                XYZ p = uidoc.ActiveView is ViewPlan
                    ? uidoc.Selection.PickPoint(ObjectSnapTypes.Endpoints | ObjectSnapTypes.Midpoints | ObjectSnapTypes.Nearest
                                                | ObjectSnapTypes.Intersections | ObjectSnapTypes.Perpendicular
                                                | ObjectSnapTypes.Centers | ObjectSnapTypes.Points, prompt)
                    : uidoc.Selection.PickObject(ObjectType.PointOnElement, new DwgFilter(), prompt).GlobalPoint;
                return path.Nearest(P(p));
            }
            catch (Autodesk.Revit.Exceptions.OperationCanceledException)
            {
                return -1;
            }
        }

        sealed class DwgFilter : ISelectionFilter
        {
            public bool AllowElement(Element e) => e is ImportInstance;
            public bool AllowReference(Reference r, XYZ p) => true;
        }
    }
}
