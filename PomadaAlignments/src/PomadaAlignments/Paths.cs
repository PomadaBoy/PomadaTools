using System;
using System.Collections.Generic;
using System.Linq;

namespace PomadaAlignments
{
    /// <summary>Connected pieces, one after the other, with stations running through all of them.</summary>
    public sealed class AlignmentPath
    {
        const double Mm = Piece.Mm;
        /// <summary>Pieces shorter than this are left out (Revit makes no curve under about 0.8 mm).</summary>
        public const double Shortest = 2 * Mm;
        const double Same = 0.01 * Mm;

        public readonly List<Piece> Pieces = new List<Piece>();
        readonly List<double> _starts = new List<double>();
        /// <summary>The largest gap between two pieces that was closed.</summary>
        public double LargestGap { get; private set; }

        public AlignmentPath(IEnumerable<Piece> pieces)
        {
            foreach (Piece p in pieces)
            {
                Piece next = p;
                if (next.Length < Shortest) continue;
                if (Pieces.Count > 0)
                {
                    Piece last = Pieces[Pieces.Count - 1];
                    double gap = last.End.To(next.Start);
                    LargestGap = Math.Max(LargestGap, gap);
                    if (gap > 1e-9)
                    {
                        // move the end of a straight line rather than bend a curve
                        if (!(next is LinePiece) && last is LinePiece)
                            Pieces[Pieces.Count - 1] = last.Reversed().WithStart(next.Start).Reversed();
                        else next = next.WithStart(last.End);
                    }
                }
                Pieces.Add(next);
            }
            foreach (Piece p in Pieces)
            {
                _starts.Add(Length);
                Length += p.Length;
            }
        }

        public double Length { get; }
        public string Layer => Pieces.Count > 0 ? Pieces[0].Layer : "";
        public P3 Start => Pieces[0].Start;
        public P3 End => Pieces[Pieces.Count - 1].End;

        int Index(double s)
        {
            int i = _starts.BinarySearch(s);
            return Math.Max(0, i < 0 ? ~i - 1 : i);
        }

        public P3 At(double s)
        {
            int i = Index(s);
            return Pieces[i].At(Math.Max(0, Math.Min(Pieces[i].Length, s - _starts[i])));
        }

        public P3 Direction(double s)
        {
            int i = Index(s);
            return Pieces[i].Direction(Math.Max(0, Math.Min(Pieces[i].Length, s - _starts[i])));
        }

        /// <summary>The station closest to p in plan.</summary>
        public double Nearest(P3 p)
        {
            double best = double.MaxValue, at = 0;
            for (int i = 0; i < Pieces.Count; i++)
            {
                double s = Pieces[i].Nearest(p), d = Pieces[i].At(s).ToXY(p);
                if (d < best) { best = d; at = _starts[i] + s; }
            }
            return at;
        }

        public AlignmentPath Reversed() => new AlignmentPath(Pieces.AsEnumerable().Reverse().Select(p => p.Reversed()));

        /// <summary>From station s0 to s1; the other way round when s1 is the smaller one.</summary>
        public AlignmentPath Part(double s0, double s1)
        {
            if (s1 < s0) return Part(s1, s0).Reversed();
            var parts = new List<Piece>();
            for (int i = 0; i < Pieces.Count; i++)
            {
                double a = Math.Max(0, s0 - _starts[i]), b = Math.Min(Pieces[i].Length, s1 - _starts[i]);
                if (b - a < 1e-9) continue;
                parts.Add(a == 0 && b == Pieces[i].Length ? Pieces[i] : Pieces[i].Part(a, b));
            }
            return new AlignmentPath(parts);
        }

        /// <summary>The path cut at the stations (any order; those at an end or twice the same are ignored).</summary>
        public List<AlignmentPath> SplitAt(IEnumerable<double> stations)
        {
            var cuts = new List<double> { 0 };
            foreach (double s in stations.OrderBy(x => x))
                if (s - cuts[cuts.Count - 1] > 10 * Mm && Length - s > 10 * Mm) cuts.Add(s);
            cuts.Add(Length);
            return cuts.Zip(cuts.Skip(1), Part).Where(p => p.Pieces.Count > 0).ToList();
        }

        /// <summary>Stations where the path turns by more than the angle: a swept blend cannot go round a corner.</summary>
        public List<double> Corners(double degrees)
        {
            var at = new List<double>();
            for (int i = 1; i < Pieces.Count; i++)
                if (Turn(Pieces[i - 1], Pieces[i]) > degrees * Math.PI / 180) at.Add(_starts[i]);
            return at;
        }

        /// <summary>The same path in plan with an even slope from z0 to z1.</summary>
        public AlignmentPath WithHeights(double z0, double z1) =>
            new AlignmentPath(Pieces.Select((p, i) => p.WithHeights(
                z0 + (z1 - z0) * _starts[i] / Length, z0 + (z1 - z0) * (_starts[i] + p.Length) / Length)));

        IEnumerable<P3> Nodes(double tol) =>
            Pieces.SelectMany((p, i) => p.Chords(tol).Skip(i == 0 ? 0 : 1).Select(p.At));

        public double LowestZ => Nodes(Mm).Min(p => p.Z);
        public double HighestZ => Nodes(Mm).Max(p => p.Z);
        public bool IsLevel => HighestZ - LowestZ < Same;

        /// <summary>
        /// Points whose straight connections are at most tol off the path. Points too close together for a
        /// Revit line are left out.
        /// </summary>
        public List<P3> Chords(double tol)
        {
            var pts = new List<P3>();
            foreach (P3 p in Nodes(tol))
                if (pts.Count == 0 || pts[pts.Count - 1].To(p) > Shortest) pts.Add(p);
            if (pts.Count > 1 && pts[pts.Count - 1].To(End) > 0) pts[pts.Count - 1] = End;
            return pts;
        }

        /// <summary>How far the path is from the straight connections of the points, at most.</summary>
        public double DeviationFrom(IList<P3> points)
        {
            double worst = 0;
            int near = 0;
            int n = Math.Max(200, points.Count * 8);
            for (int i = 0; i <= n; i++)
            {
                P3 p = At(Length * i / n);
                double best = double.MaxValue;
                int at = near;
                for (int k = Math.Max(0, near - 2); k + 1 < points.Count && k < near + 12; k++)
                {
                    double d = p.ToSegment(points[k], points[k + 1]);
                    if (d < best) { best = d; at = k; }
                }
                near = at;
                worst = Math.Max(worst, best);
            }
            return worst;
        }

        /// <summary>Straight pieces in line become one, and so do arcs on the same circle.</summary>
        public AlignmentPath Simplified()
        {
            var list = new List<Piece>();
            var joints = new List<P3>();                 // inside the last straight piece
            foreach (Piece p in Pieces)
            {
                Piece last = list.Count > 0 ? list[list.Count - 1] : null;
                if (last is LinePiece && p is LinePiece && last.Direction(0).Dot(p.Direction(0)) > 0)
                {
                    joints.Add(p.Start);
                    if (joints.All(j => j.ToSegment(last.Start, p.End) < Same))
                    {
                        list[list.Count - 1] = new LinePiece(last.Start, p.End) { Layer = p.Layer };
                        continue;
                    }
                }
                joints.Clear();
                ArcPiece both = last is ArcPiece a && p is ArcPiece b ? a.Merged(b, Same) : null;
                if (both != null) list[list.Count - 1] = both;
                else list.Add(p);
            }
            return new AlignmentPath(list) { LargestGap = LargestGap };
        }

        /// <summary>
        /// Rounds off polylines that stand for a curve (a transition curve comes from Civil 3D as many short
        /// straight pieces): the smooth curve goes through all of their points. Real straights and corners stay.
        /// </summary>
        public AlignmentPath Smoothed(out int smoothed)
        {
            smoothed = 0;
            var list = new List<Piece>();
            for (int i = 0; i < Pieces.Count;)
            {
                int j = i;
                while (j + 1 < Pieces.Count && SameCurve(Pieces[j], Pieces[j + 1])) j++;
                if (j - i + 1 < 3) { list.Add(Pieces[i++]); continue; }
                P3? before = i > 0 && Turn(Pieces[i - 1], Pieces[i]) < SmallTurn ? Pieces[i - 1].Direction(Pieces[i - 1].Length) : (P3?)null;
                P3? after = j + 1 < Pieces.Count && Turn(Pieces[j], Pieces[j + 1]) < SmallTurn ? Pieces[j + 1].Direction(0) : (P3?)null;
                var pts = Pieces.Skip(i).Take(j - i + 1).Select(p => p.Start).Concat(new[] { Pieces[j].End }).ToList();
                list.Add(new PointsPiece(Curve(pts, before, after)) { Layer = Pieces[i].Layer });
                smoothed += j - i + 1;
                i = j + 1;
            }
            return new AlignmentPath(list) { LargestGap = LargestGap };
        }

        const double SmallTurn = 5 * Math.PI / 180;

        static double Turn(Piece a, Piece b) =>
            Math.Acos(Math.Max(-1, Math.Min(1, a.Direction(a.Length).Dot(b.Direction(0)))));

        static bool SameCurve(Piece a, Piece b)
        {
            if (!(a is LinePiece && b is LinePiece)) return false;
            double ratio = a.Length / b.Length;
            return ratio < 3 && ratio > 1 / 3.0 && Turn(a, b) < SmallTurn;
        }

        /// <summary>A cubic through the points, as points closer than 0.01 mm to it; the end directions if known.</summary>
        static IEnumerable<P3> Curve(List<P3> p, P3? before, P3? after)
        {
            int n = p.Count;
            var t = new P3[n];                          // slope per unit of plan length
            var h = new double[n - 1];
            var d = new P3[n - 1];
            for (int i = 0; i < n - 1; i++) { h[i] = p[i].ToXY(p[i + 1]); d[i] = (p[i + 1] - p[i]) * (1 / h[i]); }
            for (int i = 1; i < n - 1; i++) t[i] = (d[i - 1] * h[i] + d[i] * h[i - 1]) * (1 / (h[i - 1] + h[i]));
            t[0] = d[0] * 2 - t[1];
            t[n - 1] = d[n - 2] * 2 - t[n - 2];
            if (before is P3 b) t[0] = b.WithZ(t[0].Z);
            if (after is P3 a) t[n - 1] = a.WithZ(t[n - 1].Z);

            yield return p[0];
            for (int i = 0; i < n - 1; i++)
            {
                double bend = (t[i + 1] - t[i]).Length * h[i] / 8;
                int k = Math.Max(1, (int)Math.Ceiling(Math.Sqrt(bend / Same)));
                for (int j = 1; j <= k; j++)
                {
                    double u = (double)j / k, u2 = u * u, u3 = u2 * u;
                    yield return p[i] * (2 * u3 - 3 * u2 + 1) + t[i] * (h[i] * (u3 - 2 * u2 + u))
                                 + p[i + 1] * (3 * u2 - 2 * u3) + t[i + 1] * (h[i] * (u3 - u2));
                }
            }
        }
    }

    /// <summary>Finds the pieces that continue each other, on one layer.</summary>
    public sealed class Chains
    {
        readonly IList<Piece> _all;
        readonly double _tol;
        readonly bool[] _used;
        readonly Dictionary<(long, long, long), List<int>> _ends = new Dictionary<(long, long, long), List<int>>();

        public Chains(IList<Piece> all, double joinTolerance)
        {
            _all = all;
            _tol = joinTolerance;
            _used = new bool[all.Count];
            for (int i = 0; i < all.Count; i++)
            {
                AddEnd(all[i].Start, i);
                AddEnd(all[i].End, i);
            }
        }

        (long, long, long) Cell(P3 p, int dx = 0, int dy = 0, int dz = 0) =>
            ((long)Math.Floor(p.X / _tol) + dx, (long)Math.Floor(p.Y / _tol) + dy, (long)Math.Floor(p.Z / _tol) + dz);

        void AddEnd(P3 p, int i)
        {
            if (!_ends.TryGetValue(Cell(p), out List<int> list)) _ends[Cell(p)] = list = new List<int>();
            if (!list.Contains(i)) list.Add(i);
        }

        /// <summary>The path through the seed piece, followed both ways. At a branch the straightest way is taken.</summary>
        public AlignmentPath Follow(int seed)
        {
            _used[seed] = true;
            var chain = new LinkedList<Piece>();
            chain.AddLast(_all[seed]);
            for (Piece p; (p = Next(chain.Last.Value)) != null;) chain.AddLast(p);
            for (Piece p; (p = Next(chain.First.Value.Reversed())) != null;) chain.AddFirst(p.Reversed());
            return new AlignmentPath(chain);
        }

        /// <summary>Every piece in one path or another.</summary>
        public List<AlignmentPath> All()
        {
            var paths = new List<AlignmentPath>();
            for (int i = 0; i < _all.Count; i++)
            {
                if (_used[i]) continue;
                AlignmentPath path = Follow(i);
                if (path.Pieces.Count > 0) paths.Add(path);
            }
            return paths;
        }

        Piece Next(Piece from)
        {
            P3 end = from.End, dir = from.Direction(from.Length);
            Piece best = null;
            int at = -1;
            double straightest = -0.17;                  // a turn of 100 degrees or more is going back
            for (int dx = -1; dx <= 1; dx++)
            for (int dy = -1; dy <= 1; dy++)
            for (int dz = -1; dz <= 1; dz++)
            {
                if (!_ends.TryGetValue(Cell(end, dx, dy, dz), out List<int> near)) continue;
                foreach (int i in near)
                {
                    if (_used[i] || _all[i].Layer != from.Layer) continue;
                    foreach (Piece p in new[] { _all[i], _all[i].Reversed() })
                    {
                        if (p.Start.To(end) > _tol) continue;
                        double straight = dir.Dot(p.Direction(0));
                        if (straight > straightest) { straightest = straight; best = p; at = i; }
                    }
                }
            }
            if (at >= 0) _used[at] = true;
            return best;
        }
    }
}
