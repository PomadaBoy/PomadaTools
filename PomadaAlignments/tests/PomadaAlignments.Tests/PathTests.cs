using System;
using System.Collections.Generic;
using System.Linq;
using PomadaAlignments;
using Xunit;

public class PathTests
{
    const double M = 1 / 0.3048, Mm = Piece.Mm;

    static P3 Pt(double x, double y, double z = 0) => new P3(x * M, y * M, z * M);
    static LinePiece Line(P3 a, P3 b, string layer = "A") => new LinePiece(a, b) { Layer = layer };
    static ArcPiece Arc(double cx, double cy, double r, double from, double sweep, string layer = "A") =>
        new ArcPiece(cx * M, cy * M, r * M, from, sweep, 0, 0) { Layer = layer };

    static void Near(P3 expected, P3 actual, double mm = 0.001) =>
        Assert.True(expected.To(actual) < mm * Mm, $"{expected.To(actual) / Mm} mm apart");
    static void Metres(double expected, double feet, double tol = 1e-6) => Assert.InRange(feet / M, expected - tol, expected + tol);

    /// <summary>The alignment in the user's excavation drawing: line, arc R = 200 m, line, in the state grid.</summary>
    static List<Piece> Real() => new List<Piece>
    {
        Line(Pt(6601519.615, 4699587.382), Pt(6601532.810, 4699555.475)),
        Arc(6601347.989, 4699479.046, 200, Math.Atan2(4699555.475 - 4699479.046, 6601532.810 - 6601347.989), -0.05148996847),
        Line(Pt(6601536.498, 4699545.861), Pt(6601549.425, 4699509.391)),
    };

    /// <summary>40 m straight, quarter turn left with radius 30 m, 20 m straight.</summary>
    static AlignmentPath Bend() => new AlignmentPath(new Piece[]
    {
        Line(Pt(0, 0), Pt(40, 0)), Arc(40, 30, 30, -Math.PI / 2, Math.PI / 2), Line(Pt(70, 30), Pt(70, 50)),
    });

    [Fact]
    public void Arc_points_and_directions()
    {
        ArcPiece a = Arc(40, 30, 30, -Math.PI / 2, Math.PI / 2);
        Near(Pt(40, 0), a.Start);
        Near(Pt(70, 30), a.End);
        Assert.Equal(1, a.Direction(0).X, 9);
        Assert.Equal(1, a.Direction(a.Length).Y, 9);
        Near(a.Start, a.Reversed().End);
        Assert.Equal(-1, a.Reversed().Direction(0).Y, 9);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(-1)]
    public void Arc_through_three_points_goes_the_right_way(int turn)
    {
        ArcPiece a = Arc(5, 5, 20, 0.3, turn * 4.5);         // more than half a circle
        var b = (ArcPiece)ArcPiece.Through(a.Start, a.At(a.Length / 2), a.End);
        Assert.Equal(a.Sweep, b.Sweep, 9);
        Near(a.At(a.Length * 0.2), b.At(b.Length * 0.2));
    }

    [Fact]
    public void Three_points_in_line_give_a_line() =>
        Assert.IsType<LinePiece>(ArcPiece.Through(Pt(0, 0), Pt(5, 5), Pt(10, 10)));

    [Fact]
    public void Nearest_on_an_arc_and_past_its_ends()
    {
        ArcPiece a = Arc(0, 0, 10, 0, Math.PI / 2);
        Metres(10 * Math.PI / 4, a.Nearest(Pt(50, 50)));
        Metres(0, a.Nearest(Pt(10, -3)));
        Metres(a.Length / M, a.Nearest(Pt(-3, 10)));
    }

    [Fact]
    public void Follows_the_real_alignment_from_any_piece()
    {
        foreach (int seed in new[] { 0, 1, 2 })
        {
            AlignmentPath p = new Chains(Real(), 10 * Mm).Follow(seed);
            Assert.Equal(3, p.Pieces.Count);
            Metres(34.528 + 10.298 + 38.693, p.Length, 0.002);
            Assert.True(p.LargestGap < 1 * Mm);
            Assert.Empty(p.Corners(5));
        }
    }

    [Fact]
    public void Follows_pieces_drawn_in_the_other_direction_and_takes_the_straightest_way()
    {
        var all = new List<Piece>
        {
            Line(Pt(10, 0), Pt(0, 0)), Line(Pt(10, 0), Pt(20, 1)), Line(Pt(10, 0), Pt(12, 9)),
            Line(Pt(20, 1), Pt(30, 1), "other layer"), Line(Pt(0, 0), Pt(10, 0)),       // a double of the first
        };
        AlignmentPath p = new Chains(all, 10 * Mm).Follow(0);
        Assert.Equal(2, p.Pieces.Count);
        var ends = new[] { p.Start, p.End }.OrderBy(e => e.X).ToArray();
        Near(Pt(0, 0), ends[0]);
        Near(Pt(20, 1), ends[1]);
    }

    [Fact]
    public void Lines_at_another_height_are_not_connected()
    {
        var all = new List<Piece> { Line(Pt(0, 0, 0), Pt(10, 0, 0)), Line(Pt(10, 0, 5), Pt(20, 0, 5)) };
        Assert.Single(new Chains(all, 10 * Mm).Follow(0).Pieces);
        Assert.Equal(2, new Chains(all, 10 * Mm).All().Count);
    }

    [Fact]
    public void Small_gaps_are_closed_without_bending_the_arc()
    {
        ArcPiece arc = Arc(40, 30, 30, -Math.PI / 2, Math.PI / 2);
        AlignmentPath p = new AlignmentPath(new Piece[] { Line(Pt(0, 0), Pt(39.996, 0)), arc, Line(Pt(70, 30.005), Pt(70, 50)) });
        Assert.Equal(5, p.LargestGap / Mm, 3);
        Assert.Equal(30, ((ArcPiece)p.Pieces[1]).Radius / M, 9);
        for (int i = 1; i < p.Pieces.Count; i++) Near(p.Pieces[i - 1].End, p.Pieces[i].Start, 1e-6);
    }

    [Fact]
    public void Part_between_two_clicks_also_backwards()
    {
        AlignmentPath bend = Bend();
        double a = bend.Nearest(Pt(30, 7)), b = bend.Nearest(Pt(90, 40));     // beside the path
        AlignmentPath part = bend.Part(a, b);
        Near(Pt(30, 0), part.Start);
        Near(Pt(70, 40), part.End);
        Metres(10 + 15 * Math.PI + 10, part.Length);
        AlignmentPath back = bend.Part(b, a);
        Near(part.Start, back.End);
        Near(part.End, back.Start);
    }

    [Fact]
    public void Split_at_piers_keeps_the_length_and_ignores_the_ends()
    {
        AlignmentPath bend = Bend();
        List<AlignmentPath> parts = bend.SplitAt(new[] { 60 * M, 0, 20 * M, 20 * M + Mm, bend.Length });
        Assert.Equal(3, parts.Count);
        Metres(bend.Length / M, parts.Sum(p => p.Length));
        Near(Pt(20, 0), parts[0].End);
        Near(parts[1].End, parts[2].Start);
    }

    [Fact]
    public void Even_slope_runs_through_all_pieces_and_parts()
    {
        AlignmentPath p = Bend().WithHeights(39 * M, 41 * M);
        Metres(39, p.Start.Z);
        Metres(41, p.End.Z);
        Metres(39 + 2 * 40 / (60 + 15 * Math.PI), p.Pieces[1].Start.Z);
        Metres(40, p.At(p.Length / 2).Z);
        Metres(40, p.Part(p.Length / 2, p.Length).Start.Z);
        Assert.False(p.IsLevel);
        Assert.True(Bend().WithHeights(39 * M, 39 * M).IsLevel);
    }

    [Theory]
    [InlineData(0.0)]
    [InlineData(4.0)]
    public void Chords_stay_within_the_tolerance(double climb)
    {
        AlignmentPath p = Bend().WithHeights(0, climb * M);
        List<P3> pts = p.Chords(1 * Mm);
        double off = p.DeviationFrom(pts) / Mm;
        Assert.InRange(off, 0.5, 1.001);
        Near(p.Start, pts[0]);
        Near(p.End, pts[pts.Count - 1]);
        Assert.InRange(pts.Count, 80, 110);                  // R = 30 m: a chord is about 0.49 m
    }

    [Fact]
    public void Pieces_in_line_and_on_one_circle_become_one()
    {
        AlignmentPath p = new AlignmentPath(new Piece[]
        {
            Line(Pt(0, 0), Pt(10, 0)), Line(Pt(10, 0), Pt(25, 0)), Line(Pt(25, 0), Pt(40, 0)),
            Arc(40, 30, 30, -Math.PI / 2, 0.5), Arc(40, 30, 30, -Math.PI / 2 + 0.5, 0.7),
        }).Simplified();
        Assert.Equal(2, p.Pieces.Count);
        Metres(40 + 30 * 1.2, p.Length);
        Assert.Equal(2, p.WithHeights(1, 9).Simplified().Pieces.Count);
        // a very flat curve is not a straight line
        var flat = Enumerable.Range(0, 11).Select(i => Pt(i * 5, i * i * 0.0005)).ToList();
        Assert.Equal(10, new AlignmentPath(flat.Zip(flat.Skip(1), (a, b) => Line(a, b))).Simplified().Pieces.Count);
    }

    [Fact]
    public void A_transition_curve_drawn_as_a_polyline_is_rounded_off_and_straights_are_kept()
    {
        ArcPiece arc = Arc(40, 200, 200, -Math.PI / 2, 0.2);              // 40 m of R = 200 m in 2 m chords
        var pts = Enumerable.Range(0, 21).Select(i => arc.At(arc.Length * i / 20)).ToList();
        var pieces = new List<Piece> { Line(Pt(0, 0), Pt(40, 0)) };
        pieces.AddRange(pts.Zip(pts.Skip(1), (a, b) => Line(a, b)));
        AlignmentPath p = new AlignmentPath(pieces).Smoothed(out int smoothed);
        Assert.Equal(20, smoothed);
        Assert.Equal(2, p.Pieces.Count);
        Assert.IsType<LinePiece>(p.Pieces[0]);
        // closer to the true arc than the polyline, whose chords are 2.5 mm off
        double off = Enumerable.Range(0, 400).Max(i =>
        {
            P3 q = p.Pieces[1].At(p.Pieces[1].Length * i / 399);
            return Math.Abs(q.ToXY(new P3(arc.CX, arc.CY, 0)) - arc.Radius);
        });
        Assert.InRange(off / Mm, 0, 0.1);
    }

    [Fact]
    public void Corners_are_found_and_not_rounded_off()
    {
        AlignmentPath p = new AlignmentPath(new Piece[]
        {
            Line(Pt(0, 0), Pt(10, 0)), Line(Pt(10, 0), Pt(20, 0.5)), Line(Pt(20, 0.5), Pt(30, 8)), Line(Pt(30, 8), Pt(40, 16)),
        });
        Metres(p.Pieces[0].Length / M + p.Pieces[1].Length / M, Assert.Single(p.Corners(5)));
        p.Smoothed(out int smoothed);
        Assert.Equal(0, smoothed);
    }

    [Fact]
    public void Other_curves_come_as_points_and_can_be_cut_and_simplified()
    {
        var pts = Enumerable.Range(0, 2001).Select(i => { double t = Math.PI * i / 2000; return Pt(50 * Math.Cos(t), 20 * Math.Sin(t)); });
        var half = new PointsPiece(pts);
        var path = new AlignmentPath(new Piece[] { half });
        List<P3> chords = path.Chords(1 * Mm);
        Assert.InRange(chords.Count, 50, 400);
        Assert.InRange(path.DeviationFrom(chords) / Mm, 0, 1.001);
        AlignmentPath part = path.Part(path.Nearest(Pt(0, 90)), path.Length);
        Near(Pt(0, 20), part.Start, 0.1);
        Metres(path.Length / M / 2, part.Length, 1e-3);
        Assert.Equal(0, path.Nearest(Pt(90, 0)), 6);
    }

    [Fact]
    public void Many_short_lines_are_chained_quickly()
    {
        var all = new List<Piece>();
        for (int row = 0; row < 40; row++)
            for (int i = 0; i < 1000; i++)
                all.Add(Line(Pt(i, row * 3), Pt(i + 1, row * 3)));
        var clock = System.Diagnostics.Stopwatch.StartNew();
        List<AlignmentPath> paths = new Chains(all, 10 * Mm).All();
        Assert.Equal(40, paths.Count);
        Assert.All(paths, p => Assert.Single(p.Simplified().Pieces.Take(2)));
        Assert.True(clock.ElapsedMilliseconds < 10000, $"{clock.ElapsedMilliseconds} ms");
    }
}
