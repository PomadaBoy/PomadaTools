using System;
using System.Collections.Generic;
using System.Linq;

namespace RevitThreeExport.Core
{
    /// <summary>
    /// How much of an element is of each material: "materialVolumes" in its extras, m³ by the
    /// material's name. "materials" are those of the faces drawn, which say nothing of the layers
    /// inside a wall or a slab, nor of how much there is of each.
    /// </summary>
    public static class MaterialVolumes
    {
        /// <summary>The name of a face without a material (<see cref="GlbMaterial.Name"/>).</summary>
        public const string None = "Default";

        /// <summary>
        /// volumes: a material's name and its volume, m³ (one name more than once: added up);
        /// drawn: the element's "materials"; total: its volume, m³. Null when they add nothing:
        /// no volumes, or only the one material that is drawn. What has no material is under
        /// <see cref="None"/> when a face without one is drawn and the volumes leave some over.
        /// </summary>
        public static JsonObject Of(IEnumerable<KeyValuePair<string, double>> volumes, ICollection<string> drawn, double total)
        {
            var o = new JsonObject();
            double sum = 0;
            foreach (var g in volumes.Where(v => !string.IsNullOrEmpty(v.Key) && v.Value > 1e-9).GroupBy(v => v.Key, StringComparer.Ordinal))
            {
                var v = g.Sum(x => x.Value);
                o[g.Key] = Math.Round(v, 9);
                sum += v;
            }
            if (o.Count == 0) return null;
            if (drawn.Contains(None) && !o.ContainsKey(None) && sum < 0.99 * total) o[None] = Math.Round(total - sum, 9);
            return o.Count == 1 && drawn.Count == 1 && o.ContainsKey(drawn.First()) ? null : o;
        }
    }
}
