using System;

namespace RevitThreeExport.Core
{
    /// <summary>Which volume of an element counts: "volume_m3" in its extras.</summary>
    public static class ElementVolume
    {
        /// <summary>
        /// bar: Revit's Reinforcement Volume of a rebar element, the one a reinforcement list
        /// counts with; null for anything else. A bar is drawn with its Model Bar Diameter, with
        /// the ribs in it, so its solids are too much. solids: what the solids drawn add up to.
        /// computed: Revit's Volume parameter, for an element without solids. The last two are
        /// asked only when needed. All in one unit.
        /// </summary>
        public static double Of(double? bar, Func<double> solids, Func<double> computed)
        {
            if (bar > 0 && !double.IsInfinity(bar.Value)) return bar.Value;
            var drawn = solids();
            return drawn > 0 ? drawn : computed();
        }
    }
}
