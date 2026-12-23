using RevitThreeExport.Core;
using Xunit;

namespace RevitThreeExport.Tests
{
    /// <summary>A damaged mesh is left out by itself; before, it stopped the whole export.</summary>
    public class SoundTests
    {
        private static readonly double[] Triangle = { 0, 0, 0, 1, 0, 0, 0, 1, 0 };

        [Fact]
        public void AWholeMeshIsSound()
        {
            Assert.True(MeshMath.IsSound(Triangle, new[] { 0, 1, 2 }));
        }

        [Theory]
        [InlineData(double.NaN)]
        [InlineData(double.PositiveInfinity)]
        [InlineData(double.NegativeInfinity)]
        [InlineData(1e300)]   // a double, but no float32
        public void APointThatIsNoNumberIsNot(double bad)
        {
            var points = (double[])Triangle.Clone();
            points[4] = bad;
            Assert.False(MeshMath.IsSound(points, new[] { 0, 1, 2 }));
        }

        [Theory]
        [InlineData(3)]
        [InlineData(-1)]
        public void ACornerWithoutAPointIsNot(int corner)
        {
            Assert.False(MeshMath.IsSound(Triangle, new[] { 0, 1, corner }));
        }
    }
}
