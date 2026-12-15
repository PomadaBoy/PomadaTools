using System.IO;
using System.Linq;
using Autodesk.Revit.DB;

namespace PomadaPoints
{
    /// <summary>
    /// The one-point adaptive family "PB Point": an adaptive placement point that keeps the global axes, with a
    /// small 3D cross of model lines on the subcategory "PB Point" so the point can be seen in every view.
    /// </summary>
    public static class PointFamily
    {
        public const string FamilyName = "PB Point";
        public const string SubcategoryName = "PB Point";
        const double CrossHalf = 100.0 / 304.8;      // the cross reaches 100 mm from the point each way

        public static Family Find(Document doc) =>
            new FilteredElementCollector(doc).OfClass(typeof(Family)).Cast<Family>()
                .FirstOrDefault(f => f.Name == FamilyName);

        public static bool IsPointInstance(Element e) =>
            e is FamilyInstance fi && fi.Symbol?.Family?.Name == FamilyName;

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

        /// <summary>Builds the family from Revit's "Generic Model Adaptive" template and loads it.</summary>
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

                    GraphicsStyle style = MarkerStyle(fam);
                    double h = CrossHalf;
                    Reference xy = point.GetCoordinatePlaneReferenceXY();
                    Reference xz = point.GetCoordinatePlaneReferenceXZ();
                    MarkerLine(fam, style, xy, new XYZ(-h, 0, 0), new XYZ(h, 0, 0));
                    MarkerLine(fam, style, xy, new XYZ(0, -h, 0), new XYZ(0, h, 0));
                    MarkerLine(fam, style, xz, new XYZ(0, 0, -h), new XYZ(0, 0, h));
                    t.Commit();
                }
                string path = Path.Combine(Path.GetTempPath(), FamilyName + ".rfa");
                fam.SaveAs(path, new SaveAsOptions { OverwriteExistingFile = true });
                return fam.LoadFamily(doc);
            }
            finally
            {
                fam.Close(false);
            }
        }

        static GraphicsStyle MarkerStyle(Document fam)
        {
            Category parent = fam.OwnerFamily.FamilyCategory;
            Category sub = parent.SubCategories.Cast<Category>().FirstOrDefault(c => c.Name == SubcategoryName)
                           ?? fam.Settings.Categories.NewSubcategory(parent, SubcategoryName);
            sub.LineColor = new Color(255, 80, 0);
            sub.SetLineWeight(3, GraphicsStyleType.Projection);
            return sub.GetGraphicsStyle(GraphicsStyleType.Projection);
        }

        /// <summary>A model line between two hidden points that sit on one of the adaptive point's planes, so the
        /// line moves with the adaptive point.</summary>
        static void MarkerLine(Document fam, GraphicsStyle style, Reference plane, XYZ a, XYZ b)
        {
            var ends = new ReferencePointArray();
            foreach (XYZ p in new[] { a, b })
            {
                PointOnPlane on = PointOnPlane.NewPointOnPlane(fam, plane, p, XYZ.BasisX);
                ReferencePoint rp = fam.FamilyCreate.NewReferencePoint(on);
                rp.Visible = false;
                ends.Append(rp);
            }
            CurveByPoints line = fam.FamilyCreate.NewCurveByPoints(ends);
            line.IsReferenceLine = false;
            line.Subcategory = style;
        }
    }
}
