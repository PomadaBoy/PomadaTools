using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;
using Autodesk.Revit.UI.Selection;

namespace PomadaPoints
{
    /// <summary>One picked face with the transform from its own coordinates to the model's.</summary>
    public sealed class Surface
    {
        const double Margin = 1.0 / 304.8;             // 1 mm
        readonly Face face;
        readonly Transform toModel, toFace;
        readonly double minX, maxX, minY, maxY, minZ, maxZ;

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
            minX = pts.Min(p => p.X); maxX = pts.Max(p => p.X);
            minY = pts.Min(p => p.Y); maxY = pts.Max(p => p.Y);
            minZ = pts.Min(p => p.Z); maxZ = pts.Max(p => p.Z);
        }

        /// <summary>The highest point of the face straight above or below p (same X and Y), or null.</summary>
        internal XYZ Vertical(XYZ p)
        {
            if (p.X < minX - Margin || p.X > maxX + Margin || p.Y < minY - Margin || p.Y > maxY + Margin) return null;
            Line ray = Line.CreateBound(toFace.OfPoint(new XYZ(p.X, p.Y, maxZ + 1.0)),
                                        toFace.OfPoint(new XYZ(p.X, p.Y, minZ - 1.0)));
            if (face.Intersect(ray, out IntersectionResultArray hits) != SetComparisonResult.Overlap || hits == null)
                return null;
            double? top = null;
            foreach (IntersectionResult hit in hits)
            {
                double z = toModel.OfPoint(hit.XYZPoint).Z;
                if (top == null || z > top) top = z;
            }
            return top == null ? null : new XYZ(p.X, p.Y, top.Value);
        }

        /// <summary>The nearest point of the face (the point moves perpendicular to it), or null when the
        /// perpendicular foot falls outside the face.</summary>
        internal XYZ Nearest(XYZ p, out double distance)
        {
            IntersectionResult r = face.Project(toFace.OfPoint(p));
            distance = r?.Distance ?? double.MaxValue;
            return r == null ? null : toModel.OfPoint(r.XYZPoint);
        }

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

        /// <summary>Click elements in a linked model, then Finish; for each one the face under the click is used
        /// (all of its faces when Revit gives no click point).</summary>
        public static IList<Surface> PickLinked(UIDocument uidoc)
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
                List<Face> faces = FacesOf(e);
                if (faces.Count == 0) continue;
                if (r.GlobalPoint != null)
                    faces = new List<Face> { faces.OrderBy(f => Gap(f, tf, r.GlobalPoint)).First() };
                surfaces.AddRange(faces.Select(f => new Surface(f, tf, link.Id, true)));
            }
            return surfaces;
        }

        static double Gap(Face face, Transform toModel, XYZ click)
        {
            if (click == null) return 0;
            IntersectionResult r = face.Project(toModel.Inverse.OfPoint(click));
            return r?.Distance ?? double.MaxValue;
        }

        static List<Face> FacesOf(Element e)
        {
            var faces = new List<Face>();
            GeometryElement geo = e.get_Geometry(new Options { DetailLevel = ViewDetailLevel.Fine });
            if (geo != null) Collect(geo, faces);
            return faces;
        }

        static void Collect(GeometryElement geo, List<Face> faces)
        {
            foreach (GeometryObject o in geo)
            {
                if (o is Solid s && s.Faces.Size > 0)
                    faces.AddRange(s.Faces.Cast<Face>());
                else if (o is GeometryInstance gi)
                    Collect(gi.GetInstanceGeometry(), faces);
            }
        }
    }
}
