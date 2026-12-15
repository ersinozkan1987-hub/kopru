// Köprü güncellenirken (program kapalıyken) gösterilen küçük pencere.
//
// Köprü, kurulumu başlatmadan hemen önce bu programı güncelleme klasörüne kopyalayıp çalıştırır.
// Pencere, yeni Köprü'nün penceresi açılınca ya da en geç 90 saniye sonra kendiliğinden kapanır.
// Bir şey ters giderse yalnızca pencere görünmez; güncellemeyi etkilemez.
//
// Bağımsızlıklar: yalnızca Windows'un parçası olan .NET Framework 4.x. Derleme: derle.bat
//
// Argümanlar: --surum 0.1.21   --x 960 --y 540 (pencere ortası, fiziksel piksel)   --odak (öne gel)
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static class Program
{
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static void Main(string[] args)
    {
        // Ne olursa olsun kullanıcıya hata penceresi gösterilmez; pencere sessizce kapanır.
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (s, e) => Bitir(e.Exception);
        AppDomain.CurrentDomain.UnhandledException += (s, e) => Bitir(e.ExceptionObject);
        try
        {
            try { SetProcessDPIAware(); } catch { }
            Application.EnableVisualStyles();
            Application.Run(new Pencere(args));
        }
        catch (Exception e) { Bitir(e); }
    }

    /** Hata geçici klasördeki kayda yazılır (tanı için), pencere kapanır. */
    static void Bitir(object hata)
    {
        try { System.IO.File.AppendAllText(System.IO.Path.Combine(System.IO.Path.GetTempPath(), "kopru-guncelleme-hata.log"), DateTime.Now.ToString("s") + " " + hata + Environment.NewLine); } catch { }
        Environment.Exit(1);
    }
}

sealed class Pencere : Form
{
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int val, int size);

    const string KOPRU = "SYDV Mesaj";
    static readonly Color Vurgu = Color.FromArgb(0x0f, 0x76, 0x6e);
    static readonly Color Yazi = Color.FromArgb(0x0f, 0x17, 0x2a);
    static readonly Color Soluk = Color.FromArgb(0x5b, 0x64, 0x75);
    static readonly Color Cizgi = Color.FromArgb(0xe3, 0xe8, 0xf0);

    readonly string surum = "";
    readonly bool odak;
    readonly float o; // ölçek (DPI / 96)
    readonly Image logo;
    readonly DateTime baslangic = DateTime.Now;
    readonly Timer cizim = new Timer { Interval = 16 };
    readonly Timer denetim = new Timer { Interval = 500 };
    DateTime? yeniGoruldu;
    bool yuvarlakKose;

    public Pencere(string[] args)
    {
        int x = -1, y = -1;
        for (int i = 0; i < args.Length; i++)
        {
            string s = i + 1 < args.Length ? args[i + 1] : "";
            if (args[i] == "--surum") surum = s;
            else if (args[i] == "--x") int.TryParse(s, out x);
            else if (args[i] == "--y") int.TryParse(s, out y);
            else if (args[i] == "--odak") odak = true;
        }

        using (var g = Graphics.FromHwnd(IntPtr.Zero)) o = g.DpiX / 96f; // CreateGraphics tutamacı erken oluşturur
        using (var akis = Assembly.GetExecutingAssembly().GetManifestResourceStream("logo.png"))
            if (akis != null)
                using (var ham = Image.FromStream(akis)) logo = new Bitmap(ham); // akış kapanınca da kullanılabilsin

        Text = "Köprü güncelleniyor";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = true;
        BackColor = Color.White;
        DoubleBuffered = true;
        StartPosition = FormStartPosition.Manual;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        ClientSize = new Size(S(380), S(150));

        var ekran = x >= 0 && y >= 0 ? Screen.FromPoint(new Point(x, y)) : Screen.PrimaryScreen;
        if (x < 0 || y < 0) { x = ekran.WorkingArea.Left + ekran.WorkingArea.Width / 2; y = ekran.WorkingArea.Top + ekran.WorkingArea.Height / 2; }
        Location = new Point(
            Math.Max(ekran.WorkingArea.Left, Math.Min(x - Width / 2, ekran.WorkingArea.Right - Width)),
            Math.Max(ekran.WorkingArea.Top, Math.Min(y - Height / 2, ekran.WorkingArea.Bottom - Height)));

        cizim.Tick += (s, e) => Invalidate();
        denetim.Tick += (s, e) => Denetle();
        cizim.Start();
        denetim.Start();
    }

    int S(float v) { return (int)Math.Round(v * o); }

    /** Kullanıcı başka bir işteyse odak çalınmaz; "Şimdi güncelle"ye basıldıysa öne gelir. */
    protected override bool ShowWithoutActivation { get { return !odak; } }

    protected override CreateParams CreateParams
    {
        get { var c = base.CreateParams; c.ClassStyle |= 0x20000; /* CS_DROPSHADOW */ return c; }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        // Windows 11: yuvarlak köşe ve gölge. Windows 10'da desteklenmez; köşeler bölgeyle yuvarlatılır.
        int yuvarlak = 2; // DWMWCP_ROUND
        try { yuvarlakKose = DwmSetWindowAttribute(Handle, 33, ref yuvarlak, 4) == 0 && Environment.OSVersion.Version.Build >= 22000; } catch { }
        if (!yuvarlakKose)
            using (var yol = Yuvarlak(new RectangleF(0, 0, Width, Height), S(14))) Region = new Region(yol);
    }

    void Denetle()
    {
        if ((DateTime.Now - baslangic).TotalSeconds > 90) { Close(); return; }
        // Bu pencereden sonra başlamış bir Köprü varsa güncelleme bitmiştir.
        bool yeniPencere = false, yeniSurec = false;
        foreach (var p in Process.GetProcessesByName(KOPRU))
        {
            try
            {
                if (p.StartTime < baslangic) continue;
                yeniSurec = true;
                if (p.MainWindowHandle != IntPtr.Zero) yeniPencere = true;
            }
            catch { }
            finally { p.Dispose(); }
        }
        if (yeniSurec && yeniGoruldu == null) yeniGoruldu = DateTime.Now;
        // Penceresi görünür olunca kapanılır; görünmezse (ör. küçültülmüş açıldıysa) 8 saniye sonra.
        if (yeniPencere || (yeniGoruldu != null && (DateTime.Now - yeniGoruldu.Value).TotalSeconds > 8)) Close();
    }

    static GraphicsPath Yuvarlak(RectangleF r, float yaricap)
    {
        var yol = new GraphicsPath();
        float d = Math.Min(yaricap * 2, Math.Min(r.Width, r.Height));
        if (d <= 0) { yol.AddRectangle(r); return yol; }
        yol.AddArc(r.Left, r.Top, d, d, 180, 90);
        yol.AddArc(r.Right - d, r.Top, d, d, 270, 90);
        yol.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        yol.AddArc(r.Left, r.Bottom - d, d, d, 90, 90);
        yol.CloseFigure();
        return yol;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
        g.Clear(Color.White);
        if (!yuvarlakKose)
            using (var kalem = new Pen(Cizgi, 1))
            using (var yol = Yuvarlak(new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f), S(14)))
                g.DrawPath(kalem, yol);

        float sol = S(28), ust = S(30), logoBoy = S(56);
        // Logo (kendi yeşil, yuvarlak köşeli zeminiyle)
        if (logo != null) g.DrawImage(logo, sol, ust, logoBoy, logoBoy);

        float metinSol = sol + logoBoy + S(18);
        using (var baslik = new Font("Segoe UI Semibold", 14.5f, FontStyle.Regular, GraphicsUnit.Point))
        using (var alt = new Font("Segoe UI", 10f, FontStyle.Regular, GraphicsUnit.Point))
        using (var yazi = new SolidBrush(Yazi))
        using (var soluk = new SolidBrush(Soluk))
        {
            g.DrawString("Köprü güncelleniyor", baslik, yazi, metinSol, ust + S(2));
            string ikinci = surum.Length > 0 ? surum + " sürümü kuruluyor; birazdan açılacak." : "Yeni sürüm kuruluyor; birazdan açılacak.";
            g.DrawString(ikinci, alt, soluk, metinSol, ust + S(32));
        }

        // Belirsiz ilerleme çubuğu: kayan petrol yeşili parça
        float cubukSol = sol, cubukUst = ust + logoBoy + S(24), cubukEn = Width - 2 * sol, cubukBoy = S(5);
        using (var iz = new SolidBrush(Cizgi))
        using (var yol = Yuvarlak(new RectangleF(cubukSol, cubukUst, cubukEn, cubukBoy), cubukBoy / 2))
            g.FillPath(iz, yol);
        double t = (DateTime.Now - baslangic).TotalSeconds % 1.6 / 1.6; // 0..1
        float parcaEn = cubukEn * 0.32f;
        float bas = (float)(-parcaEn + (cubukEn + parcaEn) * (0.5 - Math.Cos(t * Math.PI) / 2));
        var parca = RectangleF.FromLTRB(Math.Max(cubukSol, cubukSol + bas), cubukUst, Math.Min(cubukSol + cubukEn, cubukSol + bas + parcaEn), cubukUst + cubukBoy);
        if (parca.Width > 1)
            using (var dolgu = new SolidBrush(Vurgu))
            using (var yol = Yuvarlak(parca, Math.Min(cubukBoy, parca.Width) / 2))
                g.FillPath(dolgu, yol);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        cizim.Stop();
        denetim.Stop();
        base.OnFormClosed(e);
    }
}
