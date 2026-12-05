using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("graphX Studio")]
[assembly: AssemblyProduct("graphX")]

internal sealed class Launcher : Form
{
    private readonly string dataDir;
    private readonly EventWaitHandle reopen;
    private readonly System.Windows.Forms.Timer activationTimer = new System.Windows.Forms.Timer();
    private readonly Label status = new Label();
    private readonly Button studio = new Button();
    private readonly Button files = new Button();
    private Process engine;
    private string runtimeDir, studioUrl;
    private bool live, stopping, finished;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string dir = Environment.GetEnvironmentVariable("GRAPHX_DATA_DIR");
        if (String.IsNullOrEmpty(dir))
            dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GraphX 2", "Studio");
        dir = Path.GetFullPath(dir);
        string signalName;
        using (var sha = SHA256.Create())
            signalName = @"Local\graphX.Windows.Studio.V2." + BitConverter.ToString(sha.ComputeHash(
                Encoding.UTF8.GetBytes(dir.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).ToUpperInvariant()))).Replace("-", "");
        bool first;
        using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, signalName, out first))
        {
            if (!first) { signal.Set(); return; }
            using (var window = new Launcher(dir, signal)) Application.Run(window);
        }
    }

    private Launcher(string dir, EventWaitHandle signal)
    {
        dataDir = dir;
        reopen = signal;
        Text = "GraphX 2 · Moteur Windows";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font = new Font("Segoe UI", 10);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(460, 152);
        status.SetBounds(18, 16, 422, 66);
        status.Text = "Démarrage de graphX…";
        studio.Text = "Ouvrir le Studio";
        files.Text = "Fichiers du tournoi";
        studio.SetBounds(18, 92, 170, 36);
        files.SetBounds(198, 92, 170, 36);
        studio.Enabled = files.Enabled = false;
        Controls.AddRange(new Control[] { status, studio, files });
        studio.Click += delegate { Open(studioUrl); };
        files.Click += delegate { Open(Path.Combine(runtimeDir, "Tournoi")); };
        Shown += async delegate { await RunEngine(); };
        FormClosing += OnClosingEngine;
        activationTimer.Interval = 250;
        activationTimer.Tick += delegate {
            if (!stopping && reopen.WaitOne(0))
            {
                WindowState = FormWindowState.Normal;
                Activate();
                if (studio.Enabled) Open(studioUrl);
            }
        };
        activationTimer.Start();
    }

    private void Open(string target)
    {
        try { Process.Start(new ProcessStartInfo(target) { UseShellExecute = true }); }
        catch (Exception error) { MessageBox.Show(this, error.Message, "Ouverture impossible"); }
    }

    private string PrepareRuntime()
    {
        var assembly = Assembly.GetExecutingAssembly();
        // The resource name is the SHA-256 of the payload. A different build gets its own directory.
        string resource = assembly.GetManifestResourceNames()[0];
        string cache = Path.Combine(dataDir, "runtime");
        string destination = Path.Combine(cache, Path.GetFileNameWithoutExtension(resource));
        if (Directory.Exists(destination)) return destination;
        Directory.CreateDirectory(cache);
        string stage = Path.Combine(cache, "extraction-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(stage);
        try
        {
            using (var stream = assembly.GetManifestResourceStream(resource))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
                zip.ExtractToDirectory(stage);
            Directory.Move(stage, destination);
        }
        finally { if (Directory.Exists(stage)) Directory.Delete(stage, true); }
        return destination;
    }

    private async Task RunEngine()
    {
        try
        {
            runtimeDir = await Task.Run((Func<string>)PrepareRuntime);
            if (stopping) return;
            var start = new ProcessStartInfo(Path.Combine(runtimeDir, "node.exe"), @"app\windows-host.cjs") {
                WorkingDirectory = runtimeDir, CreateNoWindow = true, UseShellExecute = false,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            start.EnvironmentVariables["GRAPHX_DATA_DIR"] = dataDir;
            start.EnvironmentVariables.Remove("NODE_OPTIONS");
            start.EnvironmentVariables.Remove("NODE_PATH");
            engine = Process.Start(start);
            Task<string> errors = engine.StandardError.ReadToEndAsync();
            string line;
            while ((line = await engine.StandardOutput.ReadLineAsync()) != null)
            {
                if (line == "LIVE" || line == "IDLE") live = line == "LIVE";
                if (line.StartsWith("READY ") && !stopping)
                {
                    var url = new Uri(line.Substring(6));
                    if (url.Scheme != "http" || url.Host != "127.0.0.1") throw new IOException("Adresse du Studio invalide.");
                    studioUrl = url.GetLeftPart(UriPartial.Authority);
                    status.Text = "Studio en service · " + studioUrl + "\nGarde cette fenêtre ouverte pendant le tournoi.";
                    studio.Enabled = files.Enabled = true;
                    if (Environment.GetEnvironmentVariable("GRAPHX_NO_OPEN") != "1") Open(studioUrl);
                }
            }
            string message = (await errors).Trim();
            await Task.Run(() => engine.WaitForExit());
            if (!stopping || engine.ExitCode != 0)
                throw new IOException(message.Length != 0 ? message : "Le moteur graphX s’est arrêté.");
        }
        catch (Exception error)
        {
            Environment.ExitCode = 1;
            MessageBox.Show(this, error.Message, "graphX · Erreur du moteur", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        finally
        {
            if (engine != null) { engine.StandardInput.Close(); engine.Dispose(); }
            activationTimer.Stop();
            activationTimer.Dispose();
            finished = true;
            Close();
        }
    }

    private void OnClosingEngine(object sender, FormClosingEventArgs e)
    {
        if (finished) return;
        e.Cancel = true;
        if (stopping) return;
        if (live && e.CloseReason == CloseReason.UserClosing &&
            MessageBox.Show(this, "Un graphique est à l’antenne. Arrêter graphX et la sortie OBS ?",
                "Quitter graphX", MessageBoxButtons.YesNo, MessageBoxIcon.Question,
                MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
        stopping = true;
        studio.Enabled = files.Enabled = false;
        status.Text = "Sauvegarde et arrêt du moteur…";
        if (engine != null) engine.StandardInput.Close();
    }
}
