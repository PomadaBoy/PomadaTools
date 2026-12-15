using System;

namespace PomadaPoints
{
    /// <summary>A point or vector; plain doubles, so this file needs no Revit and can be unit tested.</summary>
    public readonly struct V3
    {
        public readonly double X, Y, Z;

        public V3(double x, double y, double z) { X = x; Y = y; Z = z; }

        public static V3 operator +(V3 a, V3 b) => new V3(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
        public static V3 operator -(V3 a, V3 b) => new V3(a.X - b.X, a.Y - b.Y, a.Z - b.Z);
        public static V3 operator *(V3 a, double k) => new V3(a.X * k, a.Y * k, a.Z * k);
        public double Dot(V3 o) => X * o.X + Y * o.Y + Z * o.Z;
        public double DistanceTo(V3 o) => Math.Sqrt((this - o).Dot(this - o));
        public override string ToString() => $"({X}, {Y}, {Z})";
    }

    /// <summary>Projecting onto mesh triangles.</summary>
    public static class MeshMath
    {
        const double Inside = 1e-9;                     // barycentric slack, so points on a shared edge count

        /// <summary>The height of the triangle at (x, y) - where a vertical line through (x, y) meets it - or null
        /// when (x, y) is outside the triangle's plan or the triangle is vertical.</summary>
        public static double? HeightInTriangle(double x, double y, V3 a, V3 b, V3 c)
        {
            double d = (b.Y - c.Y) * (a.X - c.X) + (c.X - b.X) * (a.Y - c.Y);
            if (Math.Abs(d) < 1e-12) return null;
            double l1 = ((b.Y - c.Y) * (x - c.X) + (c.X - b.X) * (y - c.Y)) / d;
            double l2 = ((c.Y - a.Y) * (x - c.X) + (a.X - c.X) * (y - c.Y)) / d;
            double l3 = 1.0 - l1 - l2;
            if (l1 < -Inside || l2 < -Inside || l3 < -Inside) return null;
            return l1 * a.Z + l2 * b.Z + l3 * c.Z;
        }

        /// <summary>The point of the triangle nearest to p (Ericson, Real-Time Collision Detection, 5.1.5).</summary>
        public static V3 ClosestOnTriangle(V3 p, V3 a, V3 b, V3 c)
        {
            V3 ab = b - a, ac = c - a, ap = p - a;
            double d1 = ab.Dot(ap), d2 = ac.Dot(ap);
            if (d1 <= 0 && d2 <= 0) return a;

            V3 bp = p - b;
            double d3 = ab.Dot(bp), d4 = ac.Dot(bp);
            if (d3 >= 0 && d4 <= d3) return b;

            double vc = d1 * d4 - d3 * d2;
            if (vc <= 0 && d1 >= 0 && d3 <= 0) return a + ab * (d1 / (d1 - d3));

            V3 cp = p - c;
            double d5 = ab.Dot(cp), d6 = ac.Dot(cp);
            if (d6 >= 0 && d5 <= d6) return c;

            double vb = d5 * d2 - d1 * d6;
            if (vb <= 0 && d2 >= 0 && d6 <= 0) return a + ac * (d2 / (d2 - d6));

            double va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0)
                return b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)));

            double denom = 1.0 / (va + vb + vc);
            return a + ab * (vb * denom) + ac * (vc * denom);
        }
    }
}
