using System;
using System.Collections.Generic;
using System.Linq;

namespace PomadaAlignments
{
    /// <summary>A point or vector, in Revit's feet. No Revit types here: this file is unit-tested on its own.</summary>
    public readonly struct P3
    {
        public readonly double X, Y, Z;
        public P3(double x, double y, double z) { X = x; Y = y; Z = z; }

        public static P3 operator +(P3 a, P3 b) => new P3(a.X + b.X, a.Y + b.Y, a.Z + b.Z);
        public static P3 operator -(P3 a, P3 b) => new P3(a.X - b.X, a.Y - b.Y, a.Z - b.Z);
        public static P3 operator *(P3 a, double f) => new P3(a.X * f, a.Y * f, a.Z * f);
        public double Dot(P3 b) => X * b.X + Y * b.Y + Z * b.Z;
        public double Length => Math.Sqrt(Dot(this));
        public P3 WithZ(double z) => new P3(X, Y, z);
        public P3 Unit() { double l = Length; return l < 1e-15 ? this : this * (1 / l); }
        public double To(P3 b) => (b - this).Length;
        public double ToXY(P3 b) => Math.Sqrt((b.X - X) * (b.X - X) + (b.Y - Y) * (b.Y - Y));

        public static P3 Lerp(P3 a, P3 b, double t) => a + (b - a) * t;

        /// <summary>The distance from this point to the segment a-b.</summary>
        public double ToSegment(P3 a, P3 b)
        {
            P3 d = b - a;
            double dd = d.Dot(d);
            double t = dd < 1e-30 ? 0 : Math.Max(0, Math.Min(1, (this - a).Dot(d) / dd));
            return To(a + d * t);
        }
    }

    /// <summary>
    /// One piece of an alignment. A place on it is a station s: the distance from its start measured in plan,
    /// as on a road, so 0 is the start and Length the end.
    /// </summary>
    public abstract class Piece
    {
        public const double Mm = 1 / 304.8;

        public string Layer = "";
        public abstract double Length { get; }
        public abstract P3 At(double s);
        /// <summary>The direction of travel in plan (unit, z = 0).</summary>
        public abstract P3 Direction(double s);
        public abstract Piece Reversed();
        public abstract Piece Part(double s0, double s1);
        /// <summary>The station closest to p in plan.</summary>
        public abstract double Nearest(P3 p);
        /// <summary>Stations, from 0 to Length, whose straight chords are at most tol off the piece.</summary>
        public abstract IList<double> Chords(double tol);
        /// <summary>The same piece in plan, with an even slope from z0 to z1.</summary>
        public abstract Piece WithHeights(double z0, double z1);
        /// <summary>The same piece with its start moved a little, to close a small gap.</summary>
        public abstract Piece WithStart(P3 start);

        public P3 Start => At(0);
        public P3 End => At(Length);
        protected T Named<T>(T piece) where T : Piece { piece.Layer = Layer; return piece; }
    }

    public sealed class LinePiece : Piece
    {
        readonly P3 _a, _b;
        public LinePiece(P3 a, P3 b) { _a = a; _b = b; }

        public override double Length => _a.ToXY(_b);
        public override P3 At(double s) => Length < 1e-12 ? _a : P3.Lerp(_a, _b, s / Length);
        public override P3 Direction(double s) => (_b - _a).WithZ(0).Unit();
        public override Piece Reversed() => Named(new LinePiece(_b, _a));
        public override Piece Part(double s0, double s1) => Named(new LinePiece(At(s0), At(s1)));
        public override IList<double> Chords(double tol) => new[] { 0, Length };
        public override Piece WithHeights(double z0, double z1) => Named(new LinePiece(_a.WithZ(z0), _b.WithZ(z1)));
        public override Piece WithStart(P3 start) => Named(new LinePiece(start, _b));

        public override double Nearest(P3 p)
        {
            P3 d = (_b - _a).WithZ(0);
            double dd = d.Dot(d);
            return dd < 1e-24 ? 0 : Math.Max(0, Math.Min(1, (p - _a).WithZ(0).Dot(d) / dd)) * Length;
        }
    }

    /// <summary>A true circular arc in plan; its height changes evenly along it (level when both ends are equal).</summary>
    public sealed class ArcPiece : Piece
    {
        public readonly double CX, CY, Radius, StartAngle;
        /// <summary>Signed: positive turns left (counter-clockwise).</summary>
        public readonly double Sweep;
        readonly double _z0, _z1;

        public ArcPiece(double cx, double cy, double radius, double startAngle, double sweep, double z0, double z1)
        {
            CX = cx; CY = cy; Radius = radius; StartAngle = startAngle; Sweep = sweep; _z0 = z0; _z1 = z1;
        }

        /// <summary>The arc through three points in plan, or a straight line when they are in line.</summary>
        public static Piece Through(P3 a, P3 mid, P3 b)
        {
            double bx = mid.X - a.X, by = mid.Y - a.Y, cx = b.X - a.X, cy = b.Y - a.Y;
            double d = 2 * (bx * cy - by * cx);
            double size = Math.Max(a.ToXY(b), a.ToXY(mid));
            if (Math.Abs(d) < 1e-12 * size * size) return new LinePiece(a, b);
            double b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
            double ux = (cy * b2 - by * c2) / d, uy = (bx * c2 - cx * b2) / d;
            double x = a.X + ux, y = a.Y + uy;
            double a0 = Math.Atan2(-uy, -ux), am = Math.Atan2(mid.Y - y, mid.X - x), a1 = Math.Atan2(b.Y - y, b.X - x);
            double left = Turn(a1 - a0);
            double sweep = Turn(am - a0) <= left ? left : left - 2 * Math.PI;
            return new ArcPiece(x, y, Math.Sqrt(ux * ux + uy * uy), a0, sweep, a.Z, b.Z);
        }

        /// <summary>The angle in 0..2 pi.</summary>
        static double Turn(double a)
        {
            a %= 2 * Math.PI;
            return a < 0 ? a + 2 * Math.PI : a;
        }

        public override double Length => Radius * Math.Abs(Sweep);
        double Angle(double s) => StartAngle + Sweep * (Length < 1e-12 ? 0 : s / Length);

        public override P3 At(double s)
        {
            double a = Angle(s);
            return new P3(CX + Radius * Math.Cos(a), CY + Radius * Math.Sin(a),
                          _z0 + (_z1 - _z0) * (Length < 1e-12 ? 0 : s / Length));
        }

        public override P3 Direction(double s)
        {
            double a = Angle(s), f = Math.Sign(Sweep);
            return new P3(-Math.Sin(a) * f, Math.Cos(a) * f, 0);
        }

        public override Piece Reversed() =>
            Named(new ArcPiece(CX, CY, Radius, StartAngle + Sweep, -Sweep, _z1, _z0));

        public override Piece Part(double s0, double s1) =>
            Named(new ArcPiece(CX, CY, Radius, Angle(s0), Sweep * (s1 - s0) / Length, At(s0).Z, At(s1).Z));

        public override double Nearest(P3 p)
        {
            double a = Math.Atan2(p.Y - CY, p.X - CX);
            double along = Sweep >= 0 ? Turn(a - StartAngle) : Turn(StartAngle - a);
            double sweep = Math.Abs(Sweep);
            if (along <= sweep) return along * Radius;
            return along - sweep < 2 * Math.PI - along ? Length : 0;       // outside the arc: its nearer end
        }

        public override IList<double> Chords(double tol)
        {
            double step = 2 * Math.Acos(Math.Max(0, 1 - tol / Radius));     // a chord this wide is tol off
            int n = Math.Max(1, (int)Math.Ceiling(Math.Abs(Sweep) / step - 1e-9));
            return Enumerable.Range(0, n + 1).Select(i => Length * i / n).ToList();
        }

        public override Piece WithHeights(double z0, double z1) =>
            Named(new ArcPiece(CX, CY, Radius, StartAngle, Sweep, z0, z1));

        public override Piece WithStart(P3 start) => Named(Through(start, At(Length / 2), End));

        /// <summary>This arc and the next as one, when they lie on the same circle and slope; else null.</summary>
        public ArcPiece Merged(ArcPiece next, double tol)
        {
            if (Math.Sign(Sweep) != Math.Sign(next.Sweep) || Math.Abs(Radius - next.Radius) > tol
                || Math.Abs(CX - next.CX) > tol || Math.Abs(CY - next.CY) > tol
                || Math.Abs(Sweep + next.Sweep) > 2 * Math.PI) return null;
            var both = new ArcPiece(CX, CY, Radius, StartAngle, Sweep + next.Sweep, _z0, next._z1);
            return Math.Abs(both.At(Length).Z - End.Z) > tol ? null : Named(both);
        }
    }

    /// <summary>Any other curve (spline, ellipse, tilted arc), as points so close that their chords are the curve.</summary>
    public sealed class PointsPiece : Piece
    {
        readonly P3[] _p;
        readonly double[] _s;

        public PointsPiece(IEnumerable<P3> points)
        {
            _p = points.ToArray();
            _s = new double[_p.Length];
            for (int i = 1; i < _p.Length; i++) _s[i] = _s[i - 1] + _p[i - 1].ToXY(_p[i]);
        }

        public override double Length => _s[_s.Length - 1];

        int Segment(double s)
        {
            int i = Array.BinarySearch(_s, s);
            if (i < 0) i = ~i - 1;
            return Math.Max(0, Math.Min(_p.Length - 2, i));
        }

        public override P3 At(double s)
        {
            int i = Segment(s);
            double l = _s[i + 1] - _s[i];
            return P3.Lerp(_p[i], _p[i + 1], l < 1e-15 ? 0 : Math.Max(0, Math.Min(1, (s - _s[i]) / l)));
        }

        public override P3 Direction(double s)
        {
            int i = Segment(s);
            return (_p[i + 1] - _p[i]).WithZ(0).Unit();
        }

        public override Piece Reversed() => Named(new PointsPiece(Enumerable.Reverse(_p)));

        public override Piece Part(double s0, double s1)
        {
            var pts = new List<P3> { At(s0) };
            for (int i = 0; i < _p.Length; i++)
                if (_s[i] > s0 + 1e-9 && _s[i] < s1 - 1e-9) pts.Add(_p[i]);
            pts.Add(At(s1));
            return Named(new PointsPiece(pts));
        }

        public override double Nearest(P3 p)
        {
            double best = double.MaxValue, at = 0;
            for (int i = 0; i + 1 < _p.Length; i++)
            {
                var seg = new LinePiece(_p[i], _p[i + 1]);
                double s = seg.Nearest(p), d = seg.At(s).ToXY(p);
                if (d < best) { best = d; at = _s[i] + s; }
            }
            return at;
        }

        public override IList<double> Chords(double tol)
        {
            var keep = new SortedSet<int> { 0, _p.Length - 1 };
            var todo = new Stack<(int, int)>();
            todo.Push((0, _p.Length - 1));
            while (todo.Count > 0)
            {
                (int a, int b) = todo.Pop();
                double far = tol;
                int at = -1;
                for (int i = a + 1; i < b; i++)
                {
                    double d = _p[i].ToSegment(_p[a], _p[b]);
                    if (d > far) { far = d; at = i; }
                }
                if (at < 0) continue;
                keep.Add(at);
                todo.Push((a, at));
                todo.Push((at, b));
            }
            return keep.Select(i => _s[i]).ToList();
        }

        public override Piece WithHeights(double z0, double z1) =>
            Named(new PointsPiece(_p.Select((p, i) => p.WithZ(z0 + (z1 - z0) * _s[i] / Length))));

        public override Piece WithStart(P3 start) => Named(new PointsPiece(new[] { start }.Concat(_p.Skip(1))));
    }
}
