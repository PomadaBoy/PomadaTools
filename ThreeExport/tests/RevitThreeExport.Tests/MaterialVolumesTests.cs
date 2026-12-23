using System.Collections.Generic;
using System.Linq;
using RevitThreeExport.Core;
using Xunit;

namespace RevitThreeExport.Tests
{
    public class MaterialVolumesTests
    {
        private static string Of(double total, string[] drawn, params (string Name, double M3)[] volumes) =>
            Json.Serialize(MaterialVolumes.Of(volumes.Select(v => new KeyValuePair<string, double>(v.Name, v.M3)), drawn, total));

        [Fact]
        public void LayersInsideAreNamedWithTheirVolumes()
        {
            // a wall: plaster is all that is drawn, concrete is inside
            Assert.Equal("{\"Beton\":4,\"Malter\":0.4}", Of(4.4, new[] { "Malter" }, ("Beton", 4), ("Malter", 0.4)));
            // two layers of one material are one
            Assert.Equal("{\"Malter\":0.4,\"Beton\":4}", Of(4.4, new[] { "Malter" }, ("Malter", 0.2), ("Beton", 4), ("Malter", 0.2)));
            // painted faces are drawn, but have no volume
            Assert.Equal("{\"Beton\":2}", Of(2, new[] { "Beton", "Boja" }, ("Beton", 2), ("Boja", 0)));
        }

        [Fact]
        public void NothingWhenTheDrawnMaterialSaysIt()
        {
            Assert.Equal("null", Of(2, new[] { "Beton" }, ("Beton", 2)));
            Assert.Equal("null", Of(2, new[] { "Beton", "Boja" }));
            Assert.Equal("null", Of(0, new string[0]));
            Assert.Equal("null", Of(2, new[] { "Beton" }, ("", 2), (null, 1), ("Beton", 0)));
            // the one material inside is another than the one drawn
            Assert.Equal("{\"Beton\":2}", Of(2, new[] { "Boja" }, ("Beton", 2)));
        }

        [Fact]
        public void WhatHasNoMaterialIsTheRest()
        {
            Assert.Equal("{\"Beton\":1.5,\"Default\":0.5}", Of(2, new[] { "Beton", "Default" }, ("Beton", 1.5)));
            // rounding, or no face without a material: no rest
            Assert.Equal("{\"Beton\":1.995}", Of(2, new[] { "Beton", "Default" }, ("Beton", 1.995)));
            Assert.Equal("{\"Beton\":1.5}", Of(2, new[] { "Beton", "Boja" }, ("Beton", 1.5)));
        }
    }
}
