using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;

namespace PomadaAlignments
{
    /// <summary>What was made for one part of an alignment. Lengths and heights are in feet.</summary>
    public sealed class PartResult
    {
        public double Length, StartZ, EndZ, DeviationMm;
        public string Kind;
        /// <summary>True when the part has a helper solid, whose top edge is the path to pick.</summary>
        public bool IsHelper;
        public readonly List<ElementId> Ids = new List<ElementId>();
    }

    public sealed class BuildResult
    {
        public readonly List<PartResult> Parts = new List<PartResult>();
        /// <summary>Extra splits made at corners, as a swept blend cannot go round one.</summary>
        public int CornerSplits;
        /// <summary>Short straight DWG pieces that were rounded off to one curve.</summary>
        public int Smoothed;
        public double LargestGapMm;
        public List<ElementId> Ids => Parts.SelectMany(p => p.Ids).ToList();
    }

    /// <summary>
    /// Makes the Revit elements for the paths. A Revit model line lies in one plane, a sweep takes several pieces
    /// as its path and a swept blend only one, so:
    ///   sweep, level:           the lines and arcs as they are
    ///   sweep, climbing:        straight model lines, at most 1 mm off
    ///   swept blend, level:     one line, arc or spline (at most 1 mm off)
    ///   swept blend, climbing:  a thin helper solid whose top edge is the path (one model line when straight)
    /// </summary>
    public static class Builder
    {
        const double Mm = Piece.Mm;
        const double Tolerance = 1 * Mm;
        const double CornerDegrees = 5;
        public const string StyleName = "PB Alignment";
        public const string HelperName = "PB Alignment helper";
        static readonly Color Colour = new Color(214, 0, 147);

        /// <summary>One transaction, so one Undo. Existing lines are never touched.</summary>
        public static BuildResult Build(Document doc, IEnumerable<AlignmentPath> paths, bool sweptBlend)
        {
            var result = new BuildResult();
            using (var t = new Transaction(doc, "Alignment Lines"))
            {
                t.Start();
                t.SetFailureHandlingOptions(t.GetFailureHandlingOptions().SetFailuresPreprocessor(new NoWarnings()));
                GraphicsStyle style = Style(doc);
                foreach (AlignmentPath path in paths)
                {
                    result.LargestGapMm = Math.Max(result.LargestGapMm, path.LargestGap / Mm);
                    AlignmentPath p = path.Simplified();
                    if (!sweptBlend)
                    {
                        result.Parts.Add(ForSweep(doc, p, style));
                        continue;
                    }
                    p = p.Smoothed(out int smoothed);
                    result.Smoothed += smoothed;
                    List<double> corners = p.Corners(CornerDegrees);
                    result.CornerSplits += corners.Count;
                    foreach (AlignmentPath part in p.SplitAt(corners)) result.Parts.Add(ForSweptBlend(doc, part, style));
                }
                if (t.Commit() != TransactionStatus.Committed)
                    throw new InvalidOperationException("Revit did not accept the lines.");
            }
            return result;
        }

        static PartResult NewPart(ref AlignmentPath path)
        {
            if (path.IsLevel) path = path.WithHeights(path.Start.Z, path.Start.Z);     // exactly level
            return new PartResult { Length = path.Length, StartZ = path.Start.Z, EndZ = path.End.Z };
        }

        static PartResult ForSweep(Document doc, AlignmentPath path, GraphicsStyle style)
        {
            PartResult part = NewPart(ref path);
            if (path.IsLevel)
            {
                foreach (Piece piece in path.Pieces)
                    foreach (Curve c in Exact(piece, part)) part.Ids.Add(LevelLine(doc, c, path.Start.Z, style));
                part.Kind = path.Pieces.Count > 1 ? "lines and arcs" : path.Pieces[0] is LinePiece ? "line"
                    : !(path.Pieces[0] is ArcPiece) ? "smooth curve" : part.Ids.Count == 1 ? "arc" : "arcs";
                return part;
            }
            List<P3> pts = path.Chords(Tolerance);
            part.Kind = pts.Count == 2 ? "line" : "straight lines";
            part.DeviationMm = path.DeviationFrom(pts) / Mm;
            for (int i = 1; i < pts.Count; i++) part.Ids.Add(ClimbingLine(doc, pts[i - 1], pts[i], style));
            return part;
        }

        static PartResult ForSweptBlend(Document doc, AlignmentPath path, GraphicsStyle style)
        {
            PartResult part = NewPart(ref path);
            Piece only = path.Pieces.Count == 1 ? path.Pieces[0] : null;
            if (only is LinePiece)
            {
                part.Kind = "line";
                part.Ids.Add(path.IsLevel ? LevelLine(doc, Line.CreateBound(X(path.Start), X(path.End)), path.Start.Z, style)
                                          : ClimbingLine(doc, path.Start, path.End, style));
            }
            else if (path.IsLevel)
            {
                List<Curve> curves = only is ArcPiece ? Exact(only, part)
                                                      : new List<Curve> { Spline(path, out part.DeviationMm) };
                part.Kind = !(only is ArcPiece) ? "smooth curve" : curves.Count == 1 ? "arc" : "arcs";
                foreach (Curve c in curves) part.Ids.Add(LevelLine(doc, c, path.Start.Z, style));
            }
            else
            {
                part.Kind = "helper solid";
                part.IsHelper = true;
                part.Ids.Add(Helper(doc, path, out part.DeviationMm));
            }
            return part;
        }

        // ---------------- curves ----------------

        static XYZ X(P3 p) => new XYZ(p.X, p.Y, p.Z);

        /// <summary>A level piece as Revit curves: a line, an arc (two for more than 350 degrees) or a spline.</summary>
        static List<Curve> Exact(Piece piece, PartResult part)
        {
            if (piece is LinePiece) return new List<Curve> { Line.CreateBound(X(piece.Start), X(piece.End)) };
            if (piece is ArcPiece arc)
            {
                int n = Math.Abs(arc.Sweep) > 350 * Math.PI / 180 ? 2 : 1;
                return Enumerable.Range(0, n).Select(i => (Curve)Arc.Create(
                    X(arc.At(arc.Length * i / n)), X(arc.At(arc.Length * (i + 1) / n)),
                    X(arc.At(arc.Length * (i + 0.5) / n)))).ToList();
            }
            Curve spline = Spline(new AlignmentPath(new[] { piece }), out double off);
            part.DeviationMm = Math.Max(part.DeviationMm, off);
            return new List<Curve> { spline };
        }

        /// <summary>One spline along the path, with as few points as keep it within the tolerance.</summary>
        static HermiteSpline Spline(AlignmentPath path, out double deviationMm)
        {
            XYZ Slope(double s, double ds)
            {
                P3 d = path.Direction(s);
                double climb = (path.At(s + ds).Z - path.At(s).Z) / ds;
                return new XYZ(d.X, d.Y, climb).Normalize();
            }
            double step = path.Length * 1e-4;
            var tangents = new HermiteSplineTangents { StartTangent = Slope(0, step), EndTangent = Slope(path.Length, -step) };
            int n = Math.Max(4, (int)Math.Ceiling(path.Length / (10000 * Mm)));
            while (true)
            {
                var pts = Enumerable.Range(0, n + 1).Select(i => X(path.At(path.Length * i / n))).ToList();
                HermiteSpline spline = HermiteSpline.Create(pts, false, tangents);
                double off = Deviation(spline, path, n * 10);
                deviationMm = off / Mm;
                if (off <= Tolerance || path.Length / n < 100 * Mm || n > 2000) return spline;
                n *= 2;
            }
        }

        /// <summary>How far the path is from the curve, at most. In 3D: a spiral ramp runs above itself.</summary>
        static double Deviation(Curve c, AlignmentPath path, int samples) =>
            Enumerable.Range(0, samples + 1).Max(i => c.Project(X(path.At(path.Length * i / samples))).Distance);

        // ---------------- elements ----------------

        static ElementId LevelLine(Document doc, Curve c, double z, GraphicsStyle style) =>
            ModelLine(doc, c, Plane.CreateByNormalAndOrigin(XYZ.BasisZ, new XYZ(c.GetEndPoint(0).X, c.GetEndPoint(0).Y, z)), style);

        /// <summary>A straight line in the vertical plane through it.</summary>
        static ElementId ClimbingLine(Document doc, P3 a, P3 b, GraphicsStyle style)
        {
            XYZ normal = X((b - a).WithZ(0).Unit()).CrossProduct(XYZ.BasisZ);
            return ModelLine(doc, Line.CreateBound(X(a), X(b)), Plane.CreateByNormalAndOrigin(normal, X(a)), style);
        }

        static ElementId ModelLine(Document doc, Curve c, Plane plane, GraphicsStyle style)
        {
            ModelCurve line = doc.Create.NewModelCurve(c, SketchPlane.Create(doc, plane));
            line.LineStyle = style;
            return line.Id;
        }

        /// <summary>A thin bar with a triangular section, 60 x 60 mm, hanging under the path: its top edge is the path.</summary>
        static ElementId Helper(Document doc, AlignmentPath path, out double deviationMm)
        {
            HermiteSpline spline = Spline(path, out deviationMm);
            Transform at = spline.ComputeDerivatives(spline.GetEndParameter(0), false);
            XYZ top = at.Origin, along = at.BasisX.Normalize();
            XYZ side = along.CrossProduct(XYZ.BasisZ).Normalize(), up = side.CrossProduct(along).Normalize();
            XYZ left = top - up * (60 * Mm) - side * (30 * Mm), right = top - up * (60 * Mm) + side * (30 * Mm);
            var profile = CurveLoop.Create(new List<Curve>
                { Line.CreateBound(top, right), Line.CreateBound(right, left), Line.CreateBound(left, top) });
            Solid solid = GeometryCreationUtilities.CreateFixedReferenceSweptGeometry(
                CurveLoop.Create(new List<Curve> { spline }), 0, spline.GetEndParameter(0),
                new List<CurveLoop> { profile }, XYZ.BasisZ,
                new SolidOptions(HelperMaterial(doc), ElementId.InvalidElementId));

            // what the user picks is the solid's edge, so that is what has to be right
            double edge = double.MaxValue;
            foreach (Edge e in solid.Edges)
            {
                Curve c = e.AsCurve();
                if (c.Length > path.Length / 2) edge = Math.Min(edge, Deviation(c, path, 400) / Mm);
            }
            deviationMm = edge;

            DirectShape shape = DirectShape.CreateElement(doc, new ElementId(BuiltInCategory.OST_GenericModel));
            shape.ApplicationId = "PomadaTools";
            shape.SetShape(new List<GeometryObject> { solid });
            shape.Name = HelperName;
            shape.get_Parameter(BuiltInParameter.ALL_MODEL_INSTANCE_COMMENTS)?.Set(HelperName);
            return shape.Id;
        }

        static GraphicsStyle Style(Document doc)
        {
            Category lines = doc.Settings.Categories.get_Item(BuiltInCategory.OST_Lines);
            Category style = lines.SubCategories.Cast<Category>().FirstOrDefault(c => c.Name == StyleName);
            if (style == null)
            {
                style = doc.Settings.Categories.NewSubcategory(lines, StyleName);
                style.LineColor = Colour;
                style.SetLineWeight(5, GraphicsStyleType.Projection);
            }
            return style.GetGraphicsStyle(GraphicsStyleType.Projection);
        }

        static ElementId HelperMaterial(Document doc)
        {
            Material m = new FilteredElementCollector(doc).OfClass(typeof(Material)).Cast<Material>()
                .FirstOrDefault(x => x.Name == StyleName);
            if (m == null)
            {
                m = (Material)doc.GetElement(Material.Create(doc, StyleName));
                m.Color = Colour;
            }
            return m.Id;
        }

        /// <summary>Drops harmless warnings such as "Line is slightly off axis".</summary>
        sealed class NoWarnings : IFailuresPreprocessor
        {
            public FailureProcessingResult PreprocessFailures(FailuresAccessor failures)
            {
                failures.DeleteAllWarnings();
                return FailureProcessingResult.Continue;
            }
        }
    }
}
