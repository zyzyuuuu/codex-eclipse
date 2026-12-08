using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Threading;
using Screen = System.Windows.Forms.Screen;

[assembly: System.Reflection.AssemblyTitle("Codex 日蚀")]

internal static class EclipseLauncher
{
    internal const string PackageFamily = "OpenAI.Codex_2p2nqsd0c76g0";
    internal static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;

    [STAThread]
    private static int Main(string[] args)
    {
        bool first;
        using (var mutex = new Mutex(true, "Local\\CodexEclipseIntro", out first))
        {
            if (!first) return 0;
            try
            {
                string movie = Path.Combine(Root, "eclipse-intro.mp4");
                if (!File.Exists(movie)) throw new FileNotFoundException("找不到日蚀片头视频。", movie);

                bool preview = Array.IndexOf(args, "--preview") >= 0;
                var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
                return app.Run(new EclipseWindow(movie, preview));
            }
            catch (Exception error)
            {
                Log(error.ToString());
                MessageBox.Show(error.Message, "Codex 日蚀", MessageBoxButton.OK, MessageBoxImage.Information);
                return 1;
            }
        }
    }

    internal static void Log(string message)
    {
        try
        {
            File.AppendAllText(Path.Combine(Root, "launcher.log"),
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " " + message + Environment.NewLine);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    internal static void Activate()
    {
        object manager = null;
        try
        {
            manager = new ActivationManager();
            AllowActivationToForeground(manager, IntPtr.Zero);
            uint processId;
            int result = ((IActivationManager)manager).ActivateApplication(PackageFamily + "!App",
                null, 0, out processId);
            Marshal.ThrowExceptionForHR(result);
            Log("Requested Codex activation");
        }
        catch (Exception error)
        {
            Log("Codex activation failed: " + error.Message);
        }
        finally
        {
            if (manager != null) Marshal.ReleaseComObject(manager);
        }
    }

    [ComImport, Guid("45ba127d-10a8-46ea-8ab7-56ea9078943c")]
    private class ActivationManager { }

    [ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IActivationManager
    {
        [PreserveSig]
        int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appUserModelId,
            [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint processId);
    }

    [DllImport("ole32.dll", EntryPoint = "CoAllowSetForegroundWindow")]
    private static extern int AllowActivationToForeground(
        [MarshalAs(UnmanagedType.IUnknown)] object manager, IntPtr reserved);
}

internal sealed class EclipseWindow : Window
{
    private const double RevealSeconds = .78;
    private const double WindowWaitSeconds = 5;
    private readonly bool preview;
    private readonly MediaElement movie;
    private readonly DispatcherTimer timer;
    private readonly Stopwatch elapsed = new Stopwatch();
    private readonly Native.PixelRect monitor;

    private IntPtr host;
    private IntPtr client;
    private readonly IntPtr[] thumbnailSlices = new IntPtr[31];
    private Native.PixelSize sourceSize;
    private bool apertureReady;
    private bool mediaReady;
    private bool closing;
    private double nextProbe;
    private double filmEndedAt = -1;
    private double revealStartedAt;

    internal EclipseWindow(string file, bool preview)
    {
        this.preview = preview;
        client = preview ? IntPtr.Zero : Native.FindCodex();
        var screen = client != IntPtr.Zero ? Screen.FromHandle(client)
            : Screen.FromPoint(System.Windows.Forms.Cursor.Position);
        var bounds = screen.Bounds;
        monitor = new Native.PixelRect(bounds.Left, bounds.Top, bounds.Right, bounds.Bottom);

        Title = "Codex 日蚀";
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        ShowInTaskbar = false;
        Topmost = true;
        WindowStartupLocation = WindowStartupLocation.Manual;
        Background = Brushes.Black;

        movie = new MediaElement
        {
            LoadedBehavior = MediaState.Manual,
            UnloadedBehavior = MediaState.Manual,
            Stretch = Stretch.Uniform,
            Volume = .52,
            ScrubbingEnabled = true
        };
        Content = movie;
        timer = new DispatcherTimer(DispatcherPriority.Render)
            { Interval = TimeSpan.FromMilliseconds(16) };
        timer.Tick += Tick;
        PreviewKeyDown += delegate(object sender, KeyEventArgs args)
        {
            if (args.Key != Key.Escape) return;
            args.Handled = true;
            Finish("Skipped");
        };
        SourceInitialized += delegate
        {
            host = new WindowInteropHelper(this).Handle;
            Native.PlaceOverlay(host, monitor);
        };
        Loaded += delegate
        {
            elapsed.Start();
            EclipseLauncher.Log(preview ? "Preview started" : "Launch started");
            if (!preview && client == IntPtr.Zero) Task.Run((Action)EclipseLauncher.Activate);
            movie.Source = new Uri(file, UriKind.Absolute);
            movie.Play();
            timer.Start();
        };
        movie.MediaOpened += delegate
        {
            mediaReady = true;
            Native.PlaceOverlay(host, monitor);
            Native.ActivateWindow(host);
            EclipseLauncher.Log("Media ready " + movie.NaturalVideoWidth + "x" + movie.NaturalVideoHeight);
        };
        movie.MediaEnded += delegate
        {
            if (preview)
            {
                Finish("Film complete");
                return;
            }

            // Use the actual end of the film so the reveal starts after the last shot.
            filmEndedAt = elapsed.Elapsed.TotalSeconds;
            movie.Visibility = Visibility.Hidden;
            EclipseLauncher.Log("Film complete; starting real window handoff");
        };
        movie.MediaFailed += delegate(object sender, ExceptionRoutedEventArgs args)
        {
            EclipseLauncher.Log("Cannot play film: " + args.ErrorException.Message);
            Finish("Playback failed");
        };
        Closed += delegate
        {
            timer.Stop();
            movie.Close();
            ReleaseThumbnails();
        };
    }

    private void Tick(object sender, EventArgs args)
    {
        if (closing) return;
        double clock = elapsed.Elapsed.TotalSeconds;
        if (!mediaReady)
        {
            if (clock > 10) Finish("Playback timed out");
            return;
        }

        if (preview) return;
        if (client != IntPtr.Zero && !Native.IsWindow(client))
        {
            client = IntPtr.Zero;
            ReleaseThumbnails();
            apertureReady = false;
        }
        if (clock >= nextProbe && client == IntPtr.Zero)
        {
            nextProbe = clock + .21;
            client = Native.FindCodex();
        }

        if (filmEndedAt < 0) return;
        if (client == IntPtr.Zero)
        {
            if (clock - filmEndedAt >= WindowWaitSeconds) Finish("Window wait timed out");
            return;
        }
        if (!apertureReady)
        {
            if (!RegisterAperture())
            {
                Finish("DWM circular reveal unavailable");
                return;
            }
            apertureReady = true;
            revealStartedAt = elapsed.Elapsed.TotalSeconds;
            EclipseLauncher.Log("Live Codex window linked to the circular reveal");
            return;
        }
        double revealTime = clock - revealStartedAt;
        if (!UpdatePreview(revealTime))
        {
            Finish("DWM circular reveal interrupted");
            return;
        }
        if (revealTime >= RevealSeconds) Finish("Event horizon crossed");
    }

    private bool RegisterAperture()
    {
        if (Native.IsIconic(client)) Native.ShowWindow(client, 9);
        for (int i = 0; i < thumbnailSlices.Length; i++)
        {
            if (Native.DwmRegisterThumbnail(host, client, out thumbnailSlices[i]) == 0
                && thumbnailSlices[i] != IntPtr.Zero)
                continue;
            ReleaseThumbnails();
            return false;
        }
        if (Native.DwmQueryThumbnailSourceSize(thumbnailSlices[0], out sourceSize) == 0 &&
            sourceSize.Width > 0 && sourceSize.Height > 0)
            return true;

        ReleaseThumbnails();
        return false;
    }

    private bool UpdatePreview(double time)
    {
        Native.PixelRect viewport;
        if (!Native.TryGetClientRect(host, out viewport) || viewport.Width <= 0 || viewport.Height <= 0)
            return false;
        Native.PixelRect area = Native.VisibleBounds(client, monitor).RelativeTo(monitor);
        if (area.Width < 180 || area.Height < 110)
            area = new Native.PixelRect(0, 0, viewport.Width, viewport.Height);

        double cx = (area.Left + area.Right) * .5;
        double cy = (area.Top + area.Bottom) * .5;
        double farthest = Math.Sqrt(area.Width * (double)area.Width + area.Height * (double)area.Height) * .5;
        double growth = Smooth(time / (RevealSeconds - .08));
        double radius = farthest * growth * 1.11;
        byte opacity = (byte)Math.Round(255 * Smooth(time / .25));

        for (int i = 0; i < thumbnailSlices.Length; i++)
        {
            int top = area.Top + area.Height * i / thumbnailSlices.Length;
            int bottom = area.Top + area.Height * (i + 1) / thumbnailSlices.Length;
            double vertical = (top + bottom) * .5 - cy;
            double extent = radius * radius - vertical * vertical;
            var props = new Native.ThumbnailProperties { Flags = 8, Visible = false };
            if (extent > 0 && opacity > 0)
            {
                double halfWidth = Math.Sqrt(extent);
                int left = Math.Max(area.Left, (int)Math.Ceiling(cx - halfWidth));
                int right = Math.Min(area.Right, (int)Math.Floor(cx + halfWidth));
                if (right > left && bottom > top)
                {
                    props.Flags = 1 | 2 | 4 | 8 | 16;
                    props.Destination = new Native.PixelRect(left, top, right, bottom);
                    props.Source = new Native.PixelRect(
                        (left - area.Left) * sourceSize.Width / area.Width,
                        (top - area.Top) * sourceSize.Height / area.Height,
                        (right - area.Left) * sourceSize.Width / area.Width,
                        (bottom - area.Top) * sourceSize.Height / area.Height);
                    props.Opacity = opacity;
                    props.Visible = true;
                }
            }
            int result = Native.DwmUpdateThumbnailProperties(thumbnailSlices[i], ref props);
            if (result == 0) continue;
            EclipseLauncher.Log("DWM aperture update unavailable 0x" + result.ToString("X8"));
            return false;
        }
        return true;
    }

    private static double Smooth(double x)
    {
        x = Math.Max(0, Math.Min(1, x));
        return x * x * (3 - 2*x);
    }

    private void ReleaseThumbnails()
    {
        for (int i = 0; i < thumbnailSlices.Length; i++)
        {
            if (thumbnailSlices[i] == IntPtr.Zero) continue;
            Native.DwmUnregisterThumbnail(thumbnailSlices[i]);
            thumbnailSlices[i] = IntPtr.Zero;
        }
    }

    private void Finish(string reason)
    {
        if (closing) return;
        closing = true;
        timer.Stop();
        EclipseLauncher.Log(reason);
        if (!preview)
        {
            if (client == IntPtr.Zero || !Native.IsWindow(client)) client = Native.FindCodex();
            if (client != IntPtr.Zero)
            {
                if (Native.IsIconic(client)) Native.ShowWindow(client, 9);
                bool activated = Native.ActivateWindow(client);
                Hide();
                if (!activated)
                {
                    // MSIX activation forwards the launch to the running instance when Windows denies direct focus.
                    EclipseLauncher.Activate();
                    activated = Native.ActivateWindow(client);
                }
                EclipseLauncher.Log(activated ? "Real Codex window activated" : "Codex window revealed");
            }
        }
        if (IsVisible) Hide();
        Close();
    }
}

internal static class Native
{
    private delegate bool WindowCallback(IntPtr window, IntPtr state);

    [StructLayout(LayoutKind.Sequential)]
    internal struct PixelRect
    {
        internal int Left, Top, Right, Bottom;

        internal PixelRect(int left, int top, int right, int bottom)
        {
            Left = left; Top = top; Right = right; Bottom = bottom;
        }
        internal int Width { get { return Right - Left; } }
        internal int Height { get { return Bottom - Top; } }

        internal PixelRect RelativeTo(PixelRect area)
        {
            return new PixelRect(Left-area.Left, Top-area.Top, Right-area.Left, Bottom-area.Top);
        }

        internal static PixelRect Mix(PixelRect a, PixelRect b, double progress)
        {
            return new PixelRect(Lerp(a.Left,b.Left,progress), Lerp(a.Top,b.Top,progress),
                Lerp(a.Right,b.Right,progress), Lerp(a.Bottom,b.Bottom,progress));
        }

        private static int Lerp(int a, int b, double progress)
        {
            return (int)Math.Round(a + (b-a)*progress);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct PixelSize
    {
        internal int Width, Height;
    }

    [StructLayout(LayoutKind.Sequential)]
    internal struct ThumbnailProperties
    {
        internal uint Flags;
        internal PixelRect Destination;
        internal PixelRect Source;
        internal byte Opacity;
        [MarshalAs(UnmanagedType.Bool)] internal bool Visible;
        [MarshalAs(UnmanagedType.Bool)] internal bool ClientOnly;
    }

    internal static void PlaceOverlay(IntPtr window, PixelRect bounds)
    {
        SetWindowPos(window, new IntPtr(-1), bounds.Left, bounds.Top, bounds.Width, bounds.Height, 0x10);
    }

    internal static PixelRect VisibleBounds(IntPtr window, PixelRect monitor)
    {
        PixelRect bounds;
        if (DwmGetWindowAttribute(window, 9, out bounds, Marshal.SizeOf(typeof(PixelRect))) != 0 &&
            !GetWindowRect(window, out bounds)) return monitor;
        return new PixelRect(Math.Max(bounds.Left,monitor.Left), Math.Max(bounds.Top,monitor.Top),
            Math.Min(bounds.Right,monitor.Right), Math.Min(bounds.Bottom,monitor.Bottom));
    }

    internal static IntPtr FindCodex()
    {
        IntPtr best = IntPtr.Zero;
        EnumWindows(delegate(IntPtr window, IntPtr state)
        {
            if (!IsWindowVisible(window) || GetWindow(window,4) != IntPtr.Zero)
                return true;
            int processId;
            GetWindowThreadProcessId(window, out processId);
            try
            {
                using (var process = Process.GetProcessById(processId))
                {
                    if (!string.Equals(process.ProcessName, "ChatGPT", StringComparison.OrdinalIgnoreCase)
                        && !string.Equals(process.ProcessName, "Codex", StringComparison.OrdinalIgnoreCase))
                        return true;
                    string path = process.MainModule.FileName;
                    string install = Path.GetDirectoryName(path);
                    var folder = new DirectoryInfo(install);
                    if (string.Equals(folder.Name, "app", StringComparison.OrdinalIgnoreCase))
                        folder = folder.Parent;
                    if (folder == null) return true;
                    string package = folder.Name;
                    if (!package.StartsWith("OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)
                        || !package.EndsWith("__2p2nqsd0c76g0",StringComparison.OrdinalIgnoreCase))
                        return true;
                }
            }
            catch (ArgumentException) { return true; }
            catch (InvalidOperationException) { return true; }
            catch (System.ComponentModel.Win32Exception) { return true; }

            int cloaked;
            if (DwmGetWindowAttribute(window,14,out cloaked,4) == 0 && cloaked != 0) return true;
            PixelRect box;
            if (!IsIconic(window) && (!TryGetClientRect(window, out box) || box.Width < 360 || box.Height < 210))
                return true;

            best = window;
            return false;
        }, IntPtr.Zero);
        return best;
    }

    [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr state);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out PixelRect bounds);
    [DllImport("user32.dll", EntryPoint="GetClientRect")]
    internal static extern bool TryGetClientRect(IntPtr window, out PixelRect bounds);
    [DllImport("user32.dll", EntryPoint="SetForegroundWindow")]
    internal static extern bool ActivateWindow(IntPtr window);
    [DllImport("user32.dll")]
    private static extern bool SetWindowPos(IntPtr window, IntPtr above, int x, int y, int width, int height, uint flags);
    [DllImport("dwmapi.dll")] internal static extern int DwmRegisterThumbnail(IntPtr target, IntPtr source, out IntPtr thumbnail);
    [DllImport("dwmapi.dll")]
    internal static extern int DwmQueryThumbnailSourceSize(IntPtr thumbnail, out PixelSize size);
    [DllImport("dwmapi.dll")] internal static extern int DwmUnregisterThumbnail(IntPtr thumbnail);
    [DllImport("dwmapi.dll")]
    internal static extern int DwmUpdateThumbnailProperties(IntPtr thumbnail, ref ThumbnailProperties properties);
    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out PixelRect result, int bytes);
    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int result, int bytes);
}
