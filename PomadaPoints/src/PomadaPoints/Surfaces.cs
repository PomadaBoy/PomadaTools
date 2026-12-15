using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Selection;

namespace PomadaPoints
{
    /// <summary>One surface to project onto: a picked face (with the transform from its own coordinates to the
    /// model's), or a mesh (its triangles, in model coordinates).</summary>
    public sealed class Surface
    {
        const double Mm = 1.0 / 304.8;
        readonly Face face;
        readonly Transform toModel, toFace;
        readonly V3[] triangles;                        // a, b, c, a, b, c, ... (meshes only)
        readonly double minX, maxX, minY, maxY, minZ, maxZ, margin;

        public ElementId ElementId { get; }
        public bool Linked { get; }

        internal Surface(Face face, Transform toModel, ElementId elementId, bool linked)
        {
            this.face = face;
            this.toModel = toModel;
            toFace = toModel.Inverse;
            ElementId = elementId;
            Linked = linked;
            List<XYZ> pts = face.Triangulate().Vertices.Select(p => toModel.OfPoint(p)).ToList();
            (minX, maxX, minY, maxY, minZ, maxZ) = Box(pts);
            // the triangulation can cut inside a curved edge: look a little wider before asking the face itself
            margin = 100 * Mm + 0.02 * Math.Max(maxX - minX, maxY - minY);
        }

        Surface(V3[] triangles, ElementId elementId, bool linked)
        {
            this.triangles = triangles;
            ElementId = elementId;
            Linked = linked;
            (minX, maxX, minY, maxY, minZ, maxZ) = Box(triangles.Select(v => new XYZ(v.X, v.Y, v.Z)).ToList());
            margin = Mm;
        }

        static (double, double, double, double, double, double) Box(IList<XYZ> pts) =>
            (pts.Min(p => p.X), pts.Max(p => p.X), pts.Min(p => p.Y), pts.Max(p => p.Y),
             pts.Min(p => p.Z), pts.Max(p => p.Z));

        /// <summary>The highest point of the surface straight above or below p (same X and Y), or null.</summary>
        internal XYZ Vertical(XYZ p)
        {
            if (p.X < minX - margin || p.X > maxX + margin || p.Y < minY - margin || p.Y > maxY + margin) return null;
            double? top = triangles != null ? MeshTop(p.X, p.Y) : FaceTop(p.X, p.Y);
            return top == null ? null : new XYZ(p.X, p.Y, top.Value);
        }

        double? FaceTop(double x, double y)
        {
            Line ray = Line.CreateBound(toFace.OfPoint(new XYZ(x, y, maxZ + 1.0)),
                                        toFace.OfPoint(new XYZ(x, y, minZ - 1.0)));
            if (face.Intersect(ray, out IntersectionResultArray hits) != SetComparisonResult.Overlap || hits == null)
                return null;
            double? top = null;
            foreach (IntersectionResult hit in hits)
            {
                double z = toModel.OfPoint(hit.XYZPoint).Z;
                if (top == null || z > top) top = z;
            }
            return top;
        }

        double? MeshTop(double x, double y)
        {
            double? top = null;
            for (int i = 0; i < triangles.Length; i += 3)
            {
                double? z = MeshMath.HeightInTriangle(x, y, triangles[i], triangles[i + 1], triangles[i + 2]);
                if (z != null && (top == null || z > top)) top = z;
            }
            return top;
        }

        /// <summary>The nearest point of the surface. For a face the point moves perpendicular to it, and null comes
        /// back when the perpendicular foot falls outside the face.</summary>
        internal XYZ Nearest(XYZ p, out double distance)
        {
            if (triangles != null)
            {
                var pv = new V3(p.X, p.Y, p.Z);
                V3? best = null;
                distance = double.MaxValue;
                for (int i = 0; i < triangles.Length; i += 3)
                {
                    V3 q = MeshMath.ClosestOnTriangle(pv, triangles[i], triangles[i + 1], triangles[i + 2]);
                    double d = pv.DistanceTo(q);
                    if (d < distance) { distance = d; best = q; }
                }
                return best == null ? null : new XYZ(best.Value.X, best.Value.Y, best.Value.Z);
            }
            IntersectionResult r = face.Project(toFace.OfPoint(p));
            distance = r?.Distance ?? double.MaxValue;
            return r == null ? null : toModel.OfPoint(r.XYZPoint);
        }

        // ---------------- picking ----------------

        /// <summary>Pick faces in this model (elements, DWG 3D solids, toposolids), then Finish.</summary>
        public static IList<Surface> Pick(UIDocument uidoc)
        {
            Document doc = uidoc.Document;
            var surfaces = new List<Surface>();
            foreach (Reference r in uidoc.Selection.PickObjects(ObjectType.Face, "Pick the surfaces, then Finish"))
            {
                Element e = doc.GetElement(r);
                if (!(e?.GetGeometryObjectFromReference(r) is Face face)) continue;
                // a face can come in the element's own or in model coordinates: take the one that fits the click
                var candidates = new List<Transform> { Transform.Identity };
                if (e is Instance inst) candidates.Add(inst.GetTotalTransform());
                Transform best = candidates.OrderBy(tf => Gap(face, tf, r.GlobalPoint)).First();
                surfaces.Add(new Surface(face, best, e.Id, false));
            }
            return surfaces;
        }

        /// <summary>Click whole elements in this model (e.g. a deck whose face cannot be clicked), then Finish.
        /// All their faces and meshes are used.</summary>
        public static IList<Surface> PickElements(UIDocument uidoc)
        {
            Document doc = uidoc.Document;
            var surfaces = new List<Surface>();
            foreach (Reference r in uidoc.Selection.PickObjects(ObjectType.Element, new GeometryFilter(),
                                                                "Click the elements to project onto, then Finish"))
            {
                Element e = doc.GetElement(r);
                if (e != null) surfaces.AddRange(AllOf(e, Transform.Identity, e.Id, false));
            }
            return surfaces;
        }

        /// <summary>Click elements in a linked model, then Finish. Either the face under the click is used, or
        /// (wholeElements, or when Revit gives no click point) all faces and meshes of the element.</summary>
        public static IList<Surface> PickLinked(UIDocument uidoc, bool wholeElements)
        {
            Document doc = uidoc.Document;
            var surfaces = new List<Surface>();
            foreach (Reference r in uidoc.Selection.PickObjects(ObjectType.LinkedElement,
                                                                "Click the surfaces in the linked model, then Finish"))
            {
                if (!(doc.GetElement(r.ElementId) is RevitLinkInstance link)) continue;
                Element e = link.GetLinkDocument()?.GetElement(r.LinkedElementId);
                if (e == null) continue;
                Transform tf = link.GetTotalTransform();
                if (wholeElements || r.GlobalPoint == null)
                {
                    surfaces.AddRange(AllOf(e, tf, link.Id, true));
                    continue;
                }
                List<Face> faces = new List<Face>();
                Collect(e.get_Geometry(GeometryOptions()), faces, null);
                if (faces.Count == 0)
                    surfaces.AddRange(AllOf(e, tf, link.Id, true));      // only meshes
                else
                    surfaces.Add(new Surface(faces.OrderBy(f => Gap(f, tf, r.GlobalPoint)).First(), tf, link.Id, true));
            }
            return surfaces;
        }

        /// <summary>The old name, kept for scripts that call it.</summary>
        public static IList<Surface> PickLinked(UIDocument uidoc) => PickLinked(uidoc, false);

        static double Gap(Face face, Transform toModel, XYZ click)
        {
            if (click == null) return 0;
            IntersectionResult r = face.Project(toModel.Inverse.OfPoint(click));
            return r?.Distance ?? double.MaxValue;
        }

        static Options GeometryOptions() => new Options { DetailLevel = ViewDetailLevel.Fine };

        /// <summary>Every face and every mesh of the element; tf takes its coordinates to the model's.</summary>
        static IEnumerable<Surface> AllOf(Element e, Transform tf, ElementId id, bool linked)
        {
            var faces = new List<Face>();
            var meshes = new List<Mesh>();
            Collect(e.get_Geometry(GeometryOptions()), faces, meshes);
            foreach (Face f in faces) yield return new Surface(f, tf, id, linked);
            foreach (Mesh m in meshes)
            {
                if (m.NumTriangles == 0) continue;
                var tri = new V3[m.NumTriangles * 3];
                for (int i = 0; i < m.NumTriangles; i++)
                {
                    MeshTriangle t = m.get_Triangle(i);
                    for (int k = 0; k < 3; k++)
                    {
                        XYZ q = tf.OfPoint(t.get_Vertex(k));
                        tri[i * 3 + k] = new V3(q.X, q.Y, q.Z);
                    }
                }
                yield return new Surface(tri, id, linked);
            }
        }

        static void Collect(GeometryElement geo, List<Face> faces, List<Mesh> meshes)
        {
            if (geo == null) return;
            foreach (GeometryObject o in geo)
            {
                if (o is Solid s && s.Faces.Size > 0)
                    faces.AddRange(s.Faces.Cast<Face>());
                else if (o is Mesh m && meshes != null)
                    meshes.Add(m);
                else if (o is GeometryInstance gi)
                    Collect(gi.GetInstanceGeometry(), faces, meshes);
            }
        }

        /// <summary>Elements with geometry; not the points themselves, and not whole linked models.</summary>
        sealed class GeometryFilter : ISelectionFilter
        {
            public bool AllowElement(Element e) =>
                e.Category != null && !(e is ReferencePoint) && !(e is RevitLinkInstance) && !PointFamily.IsPointInstance(e);

            public bool AllowReference(Reference reference, XYZ position) => false;
        }
    }
}
