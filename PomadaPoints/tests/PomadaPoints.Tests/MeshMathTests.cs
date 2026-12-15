using Xunit;

namespace PomadaPoints.Tests
{
    public class MeshMathTests
    {
        static readonly V3 A = new V3(0, 0, 5), B = new V3(10, 0, 5), C = new V3(0, 10, 5);         // flat, z = 5
        static readonly V3 SA = new V3(0, 0, 0), SB = new V3(10, 0, 10), SC = new V3(0, 10, 0);     // sloped, z = x

        static void Near(V3 expected, V3 actual)
        {
            Assert.Equal(expected.X, actual.X, 9);
            Assert.Equal(expected.Y, actual.Y, 9);
            Assert.Equal(expected.Z, actual.Z, 9);
        }

        // ---------------- vertical: the height of a triangle at (x, y) ----------------

        [Fact]
        public void Height_on_a_flat_triangle() => Assert.Equal(5.0, MeshMath.HeightInTriangle(2, 2, A, B, C).Value, 9);

        [Fact]
        public void Height_on_a_sloped_triangle() =>
            Assert.Equal(3.0, MeshMath.HeightInTriangle(3, 4, SA, SB, SC).Value, 9);

        [Fact]
        public void Vertex_order_does_not_matter() =>
            Assert.Equal(3.0, MeshMath.HeightInTriangle(3, 4, SA, SC, SB).Value, 9);

        [Fact]
        public void Outside_the_plan_is_null() => Assert.Null(MeshMath.HeightInTriangle(8, 8, A, B, C));

        [Fact]
        public void On_an_edge_and_at_a_vertex_count_as_inside()
        {
            Assert.Equal(5.0, MeshMath.HeightInTriangle(5, 5, A, B, C).Value, 9);      // on b-c
            Assert.Equal(5.0, MeshMath.HeightInTriangle(0, 0, A, B, C).Value, 9);      // at a
        }

        [Fact]
        public void A_vertical_triangle_has_no_height() =>
            Assert.Null(MeshMath.HeightInTriangle(5, 0, new V3(0, 0, 0), new V3(10, 0, 0), new V3(5, 0, 10)));

        [Fact]
        public void Two_triangles_of_a_square_cover_it_without_gaps()
        {
            // a sloped square (z = 0.5 x + 2) split along its diagonal: every sample point is in one of them
            V3 p0 = new V3(0, 0, 2), p1 = new V3(4, 0, 4), p2 = new V3(4, 4, 4), p3 = new V3(0, 4, 2);
            for (double x = 0; x <= 4; x += 0.25)
                for (double y = 0; y <= 4; y += 0.25)
                {
                    double? z = MeshMath.HeightInTriangle(x, y, p0, p1, p2) ?? MeshMath.HeightInTriangle(x, y, p0, p2, p3);
                    Assert.NotNull(z);
                    Assert.Equal(0.5 * x + 2, z.Value, 9);
                }
        }

        // ---------------- perpendicular: the nearest point of a triangle ----------------

        static readonly V3 T0 = new V3(0, 0, 0), T1 = new V3(10, 0, 0), T2 = new V3(0, 10, 0);

        static V3 Closest(double x, double y, double z) => MeshMath.ClosestOnTriangle(new V3(x, y, z), T0, T1, T2);

        [Fact]
        public void Above_the_inside_drops_straight_down() => Near(new V3(2, 3, 0), Closest(2, 3, 7));

        [Fact]
        public void Beyond_a_corner_gives_the_corner()
        {
            Near(T0, Closest(-3, -4, 2));
            Near(T1, Closest(13, -1, 0));
            Near(T2, Closest(-1, 14, 5));
        }

        [Fact]
        public void Outside_an_edge_gives_the_foot_on_that_edge()
        {
            Near(new V3(4, 0, 0), Closest(4, -6, 3));          // a-b
            Near(new V3(0, 6, 0), Closest(-2, 6, 0));          // a-c
            Near(new V3(5, 5, 0), Closest(8, 8, 0));           // b-c
        }

        [Fact]
        public void A_point_on_the_triangle_is_its_own_nearest() => Near(new V3(1, 1, 0), Closest(1, 1, 0));

        [Fact]
        public void Tilted_triangle_nearest_point_is_the_perpendicular_foot()
        {
            // the plane z = x through the sloped triangle; from (2, 3, 6) the foot is (4, 3, 4)
            Near(new V3(4, 3, 4), MeshMath.ClosestOnTriangle(new V3(2, 3, 6), SA, SB, SC));
        }
    }
}
