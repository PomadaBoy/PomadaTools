using System;
using RevitThreeExport.Core;
using Xunit;

namespace RevitThreeExport.Tests
{
    public class ElementVolumeTests
    {
        private static Func<double> Not(string what) => () => throw new InvalidOperationException(what + " asked for");

        [Fact]
        public void ABarHasRevitsReinforcementVolumeNotItsSolids()
        {
            // 100 bars of 20 mm, 10 m each, drawn with a Model Bar Diameter of 23 mm
            double list = 100 * 10 * Math.PI * 0.020 * 0.020 / 4, drawn = 100 * 10 * Math.PI * 0.023 * 0.023 / 4;
            var volume = ElementVolume.Of(list, () => drawn, () => 0);
            Assert.Equal(list, volume, 12);
            Assert.Equal(2466, volume * 7850, 0);    // kg, as a reinforcement list has it; the drawn bars: 3262
            // many bars have heavy solids: they are not asked for
            Assert.Equal(list, ElementVolume.Of(list, Not("solids"), Not("parameter")), 12);
        }

        [Fact]
        public void ABarWithoutAReinforcementVolumeKeepsItsSolids()
        {
            foreach (var none in new double?[] { null, 0, -1, double.NaN, double.PositiveInfinity })
                Assert.Equal(0.4, ElementVolume.Of(none, () => 0.4, Not("parameter")));
        }

        [Fact]
        public void OtherElementsHaveTheirSolidsElseRevitsVolume()
        {
            Assert.Equal(8.5254, ElementVolume.Of(null, () => 8.5254, Not("parameter")));
            Assert.Equal(3.2, ElementVolume.Of(null, () => 0, () => 3.2));
            Assert.Equal(0, ElementVolume.Of(null, () => 0, () => 0));
        }
    }
}
