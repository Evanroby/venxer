// Venxer setup: a small native Windows app (no Node, no PowerShell, no terminal).
// Written for the C# 5 compiler that ships with Windows, so keep the syntax plain.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace Venxer
{
	static class Program
	{
		[STAThread]
		static int Main(string[] args)
		{
			try
			{
				if (args.Length >= 3 && args[0] == "--cli") return Cli(args[1], args[2]);
				Application.EnableVisualStyles();
				Application.SetCompatibleTextRenderingDefault(false);
				Application.Run(new SetupForm());
				return 0;
			}
			catch (Exception error)
			{
				MessageBox.Show(error.ToString(), "Venxer", MessageBoxButtons.OK, MessageBoxIcon.Error);
				return 1;
			}
		}

		// Headless mode: Venxer-Setup.exe --cli <install|repair|uninstall> <resources folder>
		static int Cli(string command, string resources)
		{
			try
			{
				Installer.Perform(command, resources, delegate(string line) { Console.WriteLine(line); });
				return 0;
			}
			catch (Exception error)
			{
				Console.Error.WriteLine("Failed: " + error.Message);
				return 1;
			}
		}
	}

	static class Installer
	{
		static string Env(string name)
		{
			return Environment.GetEnvironmentVariable(name) ?? "";
		}

		public static string FluxerRoot
		{
			get { return Path.Combine(Env("LOCALAPPDATA"), "fluxer_desktop"); }
		}

		public static string DefaultResources
		{
			get { return Path.Combine(FluxerRoot, "current", "resources"); }
		}

		public static string PluginsDir
		{
			get { return Path.Combine(Env("APPDATA"), "venxer", "plugins"); }
		}

		public static bool IsInstalled(string resources)
		{
			return File.Exists(Path.Combine(resources, "_app.asar")) && !File.Exists(Path.Combine(resources, "app.asar"));
		}

		static IEnumerable<string> Assets(string prefix)
		{
			foreach (string name in Assembly.GetExecutingAssembly().GetManifestResourceNames())
			{
				if (name.StartsWith(prefix, StringComparison.Ordinal)) yield return name;
			}
		}

		static void Extract(string name, string destination)
		{
			using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
			using (FileStream output = File.Create(destination))
			{
				input.CopyTo(output);
			}
		}

		static void DropLink(string path)
		{
			FileAttributes attributes;
			try
			{
				attributes = File.GetAttributes(path);
			}
			catch (FileNotFoundException)
			{
				return;
			}
			catch (DirectoryNotFoundException)
			{
				return;
			}
			if ((attributes & FileAttributes.ReparsePoint) == 0) return;
			if ((attributes & FileAttributes.Directory) != 0) Directory.Delete(path, false);
			else File.Delete(path);
		}

		static void Junction(string link, string target)
		{
			ProcessStartInfo info = new ProcessStartInfo("cmd.exe", "/c mklink /J \"" + link + "\" \"" + target + "\"");
			info.UseShellExecute = false;
			info.CreateNoWindow = true;
			info.RedirectStandardOutput = true;
			info.RedirectStandardError = true;
			using (Process process = Process.Start(info))
			{
				process.StandardOutput.ReadToEnd();
				process.StandardError.ReadToEnd();
				process.WaitForExit();
				if (process.ExitCode != 0) throw new IOException("could not link " + link);
			}
		}

		static void KillFluxer()
		{
			string prefix = FluxerRoot.TrimEnd('\\', '/') + Path.DirectorySeparatorChar;
			foreach (Process process in Process.GetProcesses())
			{
				try
				{
					string file = process.MainModule.FileName;
					if (file.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
					{
						process.Kill();
						process.WaitForExit(3000);
					}
				}
				catch (Exception)
				{
					// Not ours or not allowed to look at it: leave it alone.
				}
				finally
				{
					process.Dispose();
				}
			}
		}

		static void Retry(Action action)
		{
			for (int attempt = 1; ; attempt++)
			{
				try
				{
					action();
					return;
				}
				catch (IOException)
				{
					if (attempt == 6) throw;
				}
				catch (UnauthorizedAccessException)
				{
					if (attempt == 6) throw;
				}
				Thread.Sleep(500);
			}
		}

		static void Install(string resources)
		{
			string asar = Path.Combine(resources, "app.asar");
			string backup = Path.Combine(resources, "_app.asar");
			string app = Path.Combine(resources, "app");
			bool installed = File.Exists(backup) && !File.Exists(asar);
			if (!installed)
			{
				if (!File.Exists(asar)) throw new InvalidOperationException("no app.asar in " + resources);
				if (File.Exists(backup)) File.Delete(backup);
				DropLink(backup + ".unpacked");
				File.Move(asar, backup);
				if (Directory.Exists(asar + ".unpacked")) Junction(backup + ".unpacked", asar + ".unpacked");
			}
			string src = Path.Combine(app, "src");
			DropLink(src);
			if (Directory.Exists(app)) Directory.Delete(app, true);
			Directory.CreateDirectory(src);
			foreach (string name in Assets("src/"))
			{
				Extract(name, Path.Combine(src, name.Substring("src/".Length)));
			}
			File.WriteAllText(Path.Combine(app, "package.json"), "{\"name\":\"venxer\",\"main\":\"src/patcher.cjs\"}", new UTF8Encoding(false));
		}

		static void Uninstall(string resources)
		{
			string asar = Path.Combine(resources, "app.asar");
			string backup = Path.Combine(resources, "_app.asar");
			string app = Path.Combine(resources, "app");
			if (!File.Exists(backup)) throw new InvalidOperationException("not installed");
			if (File.Exists(asar)) File.Delete(asar);
			File.Move(backup, asar);
			DropLink(backup + ".unpacked");
			DropLink(Path.Combine(app, "src"));
			if (Directory.Exists(app)) Directory.Delete(app, true);
		}

		// The default plugins are only written the first time, so removed ones stay removed.
		static void SeedPlugins()
		{
			string dir = PluginsDir;
			if (Directory.Exists(dir)) return;
			Directory.CreateDirectory(dir);
			foreach (string name in Assets("plugins/"))
			{
				Extract(name, Path.Combine(dir, name.Substring("plugins/".Length)));
			}
		}

		public static void Perform(string command, string resources, Action<string> log)
		{
			if (command != "install" && command != "repair" && command != "uninstall") throw new ArgumentException("unknown command \"" + command + "\"");
			if (string.IsNullOrEmpty(resources) || !Directory.Exists(resources)) throw new DirectoryNotFoundException("Fluxer resources folder not found");
			log("Closing Fluxer...");
			KillFluxer();
			Thread.Sleep(1000);
			if (command == "uninstall")
			{
				Retry(delegate { Uninstall(resources); });
				log("Fluxer is back to normal.");
				return;
			}
			log("Installing...");
			Retry(delegate { Install(resources); });
			SeedPlugins();
			log("Venxer installed.");
		}
	}

	static class Theme
	{
		public static readonly Color Background = Color.FromArgb(23, 24, 28);
		public static readonly Color Card = Color.FromArgb(32, 34, 40);
		public static readonly Color Border = Color.FromArgb(50, 52, 61);
		public static readonly Color Field = Color.FromArgb(15, 16, 19);
		public static readonly Color Text = Color.FromArgb(242, 243, 245);
		public static readonly Color Dim = Color.FromArgb(148, 155, 168);
		public static readonly Color Accent = Color.FromArgb(255, 77, 133);
		public static readonly Color AccentHover = Color.FromArgb(255, 112, 160);
		public static readonly Color AccentPressed = Color.FromArgb(222, 58, 112);
		public static readonly Color Success = Color.FromArgb(67, 181, 129);
		public static readonly Color Lightning = Color.FromArgb(255, 205, 60);
		public static readonly Color Warning = Color.FromArgb(240, 178, 50);
		public static readonly Color Danger = Color.FromArgb(237, 85, 88);

		public static readonly Font Body = new Font("Segoe UI", 9.5F);
		public static readonly Font Small = new Font("Segoe UI", 8.5F);
		public static readonly Font Strong = new Font("Segoe UI Semibold", 10.5F);
		public static readonly Font Heading = new Font("Segoe UI Semibold", 12.5F);
		public static readonly Font Title = new Font("Segoe UI Semibold", 20F);
		public static readonly Font Mono = new Font("Consolas", 9F);

		public static GraphicsPath Round(Rectangle r, int radius)
		{
			int d = Math.Max(1, radius * 2);
			GraphicsPath path = new GraphicsPath();
			path.AddArc(r.X, r.Y, d, d, 180, 90);
			path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
			path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
			path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
			path.CloseFigure();
			return path;
		}
	}

	// Base for the custom drawn controls: no flicker, we paint everything ourselves.
	abstract class Surface : Control
	{
		protected Surface()
		{
			SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
		}

		protected Color Behind
		{
			get { return Parent != null ? Parent.BackColor : Theme.Background; }
		}

		protected override void OnPaintBackground(PaintEventArgs e)
		{
		}
	}

	class Card : Surface
	{
		int radius = 14;
		public int Radius
		{
			get { return radius; }
			set { radius = value; Invalidate(); }
		}

		protected override void OnPaint(PaintEventArgs e)
		{
			Graphics g = e.Graphics;
			g.Clear(Behind);
			g.SmoothingMode = SmoothingMode.AntiAlias;
			Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
			using (GraphicsPath path = Theme.Round(bounds, radius))
			using (SolidBrush fill = new SolidBrush(BackColor))
			using (Pen border = new Pen(Theme.Border))
			{
				g.FillPath(fill, path);
				g.DrawPath(border, path);
			}
		}
	}

	sealed class StatusCard : Card
	{
		string headline = "";
		string detail = "";
		Color dot = Theme.Dim;

		public void Set(Color dotColor, string headlineText, string detailText)
		{
			dot = dotColor;
			headline = headlineText;
			detail = detailText;
			Invalidate();
		}

		protected override void OnPaint(PaintEventArgs e)
		{
			base.OnPaint(e);
			Graphics g = e.Graphics;
			g.SmoothingMode = SmoothingMode.AntiAlias;
			using (SolidBrush glow = new SolidBrush(Color.FromArgb(48, dot)))
			using (SolidBrush core = new SolidBrush(dot))
			{
				g.FillEllipse(glow, 18, 20, 22, 22);
				g.FillEllipse(core, 24, 26, 10, 10);
			}
			const TextFormatFlags flags = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis;
			TextRenderer.DrawText(g, headline, Theme.Heading, new Rectangle(52, 14, Width - 170, 26), Theme.Text, flags);
			TextRenderer.DrawText(g, detail, Theme.Small, new Rectangle(52, 42, Width - 170, 34), Theme.Dim, flags | TextFormatFlags.PathEllipsis);
		}
	}

	enum ButtonKind
	{
		Primary,
		Secondary,
		Danger,
		Link
	}

	sealed class RoundButton : Surface
	{
		bool hover;
		bool pressed;
		ButtonKind kind = ButtonKind.Secondary;

		public RoundButton()
		{
			SetStyle(ControlStyles.Selectable, true);
			TabStop = true;
			Cursor = Cursors.Hand;
			Font = Theme.Strong;
			AccessibleRole = AccessibleRole.PushButton;
		}

		public ButtonKind Kind
		{
			get { return kind; }
			set { kind = value; Invalidate(); }
		}

		public void PerformClick()
		{
			if (Enabled && Visible) OnClick(EventArgs.Empty);
		}

		protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
		protected override void OnMouseLeave(EventArgs e) { hover = false; pressed = false; Invalidate(); base.OnMouseLeave(e); }
		protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { pressed = true; Focus(); Invalidate(); } base.OnMouseDown(e); }
		protected override void OnMouseUp(MouseEventArgs e)
		{
			bool click = pressed && hover && Enabled;
			pressed = false;
			Invalidate();
			base.OnMouseUp(e);
			if (click) OnClick(EventArgs.Empty);
		}
		protected override void OnKeyDown(KeyEventArgs e)
		{
			if (e.KeyCode == Keys.Space || e.KeyCode == Keys.Enter) { e.Handled = true; PerformClick(); }
			base.OnKeyDown(e);
		}
		protected override void OnEnabledChanged(EventArgs e) { Cursor = Enabled ? Cursors.Hand : Cursors.Default; Invalidate(); base.OnEnabledChanged(e); }
		protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }
		protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
		protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

		protected override void OnPaint(PaintEventArgs e)
		{
			Graphics g = e.Graphics;
			g.Clear(Behind);
			g.SmoothingMode = SmoothingMode.AntiAlias;
			Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
			Color fill = Color.Empty;
			Color border = Color.Empty;
			Color text = Theme.Text;
			bool on = Enabled;
			switch (kind)
			{
				case ButtonKind.Primary:
					fill = !on ? Color.FromArgb(44, 46, 54) : pressed ? Theme.AccentPressed : hover ? Theme.AccentHover : Theme.Accent;
					text = on ? Color.White : Color.FromArgb(108, 113, 124);
					break;
				case ButtonKind.Secondary:
					fill = !on ? Color.FromArgb(38, 40, 46) : pressed ? Color.FromArgb(40, 42, 50) : hover ? Color.FromArgb(58, 61, 72) : Color.FromArgb(47, 50, 59);
					text = on ? Theme.Text : Color.FromArgb(108, 113, 124);
					break;
				case ButtonKind.Danger:
					fill = pressed ? Color.FromArgb(70, Theme.Danger) : hover ? Color.FromArgb(40, Theme.Danger) : Color.Empty;
					border = Color.FromArgb(on ? 170 : 70, Theme.Danger);
					text = on ? Color.FromArgb(255, 122, 124) : Color.FromArgb(120, 90, 92);
					break;
				default:
					text = !on ? Color.FromArgb(108, 113, 124) : hover ? Theme.Text : Theme.Dim;
					break;
			}
			if (kind != ButtonKind.Link)
			{
				using (GraphicsPath path = Theme.Round(bounds, 10))
				{
					if (fill != Color.Empty)
					{
						using (SolidBrush brush = new SolidBrush(fill)) g.FillPath(brush, path);
					}
					if (border != Color.Empty)
					{
						using (Pen pen = new Pen(border)) g.DrawPath(pen, path);
					}
					if (Focused && ShowFocusCues && on)
					{
						Rectangle ring = Rectangle.Inflate(bounds, -3, -3);
						using (GraphicsPath inner = Theme.Round(ring, 8))
						using (Pen pen = new Pen(Color.FromArgb(160, 255, 255, 255))) g.DrawPath(pen, inner);
					}
				}
			}
			TextFormatFlags flags = TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis;
			flags |= kind == ButtonKind.Link ? TextFormatFlags.Left : TextFormatFlags.HorizontalCenter;
			TextRenderer.DrawText(g, Text, Font, new Rectangle(0, 0, Width, Height), text, flags);
		}
	}

	sealed class Marquee : Surface
	{
		readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
		float offset;

		public Marquee()
		{
			timer.Interval = 16;
			timer.Tick += delegate
			{
				offset += 0.014F;
				if (offset > 1F) offset = 0F;
				Invalidate();
			};
		}

		public bool Active
		{
			set
			{
				if (value) timer.Start();
				else timer.Stop();
			}
		}

		protected override void Dispose(bool disposing)
		{
			if (disposing) timer.Dispose();
			base.Dispose(disposing);
		}

		protected override void OnPaint(PaintEventArgs e)
		{
			Graphics g = e.Graphics;
			g.Clear(Behind);
			g.SmoothingMode = SmoothingMode.AntiAlias;
			Rectangle track = new Rectangle(0, 0, Width - 1, Height - 1);
			using (GraphicsPath path = Theme.Round(track, Height / 2))
			using (SolidBrush back = new SolidBrush(Color.FromArgb(42, 44, 52)))
			{
				g.FillPath(back, path);
				int chunk = (int)(Width * 0.34F);
				int x = (int)(offset * (Width + chunk)) - chunk;
				g.SetClip(path);
				using (LinearGradientBrush brush = new LinearGradientBrush(new Rectangle(x, 0, chunk, Height), Theme.Accent, Theme.Lightning, LinearGradientMode.Horizontal))
				{
					g.FillRectangle(brush, x, 0, chunk, Height);
				}
				g.ResetClip();
			}
		}
	}

	// The Venxer logo and app icon are embedded in the exe (ui/logo.png and ui/venxer.ico).
	static class Branding
	{
		static Bitmap logo;
		static Icon icon;

		static byte[] Read(string name)
		{
			using (Stream input = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
			{
				if (input == null) return null;
				MemoryStream copy = new MemoryStream();
				input.CopyTo(copy);
				return copy.ToArray();
			}
		}

		public static Bitmap Logo
		{
			get
			{
				if (logo == null)
				{
					byte[] bytes = Read("ui/logo.png");
					// The stream has to stay open for the life of the bitmap.
					if (bytes != null) logo = new Bitmap(new MemoryStream(bytes));
				}
				return logo;
			}
		}

		public static Icon AppIcon
		{
			get
			{
				if (icon == null)
				{
					byte[] bytes = Read("ui/venxer.ico");
					if (bytes != null) icon = new Icon(new MemoryStream(bytes));
				}
				return icon;
			}
		}
	}

	sealed class LogoMark : Surface
	{
		protected override void OnPaint(PaintEventArgs e)
		{
			Graphics g = e.Graphics;
			g.Clear(Behind);
			Bitmap image = Branding.Logo;
			if (image == null) return;
			g.SmoothingMode = SmoothingMode.AntiAlias;
			g.InterpolationMode = InterpolationMode.HighQualityBicubic;
			g.PixelOffsetMode = PixelOffsetMode.HighQuality;
			g.DrawImage(image, new Rectangle(0, 0, Width, Height));
		}
	}

	sealed class SetupForm : Form
	{
		[DllImport("dwmapi.dll")]
		static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

		[DllImport("uxtheme.dll", CharSet = CharSet.Unicode)]
		static extern int SetWindowTheme(IntPtr window, string app, string list);

		string resources = Installer.DefaultResources;
		bool busy;
		bool expanded;
		bool found;
		bool installed;
		string message;
		Color messageColor = Theme.Dim;

		readonly StatusCard card = new StatusCard();
		readonly RoundButton browse = new RoundButton();
		readonly RoundButton primary = new RoundButton();
		readonly RoundButton uninstall = new RoundButton();
		readonly RoundButton details = new RoundButton();
		readonly RoundButton close = new RoundButton();
		readonly Label step = new Label();
		readonly Label hint = new Label();
		readonly Marquee progress = new Marquee();
		readonly Card logCard = new Card();
		readonly TextBox log = new TextBox();

		public SetupForm()
		{
			Text = "Venxer Setup";
			BackColor = Theme.Background;
			ForeColor = Theme.Text;
			Font = Theme.Body;
			DoubleBuffered = true;
			StartPosition = FormStartPosition.CenterScreen;
			FormBorderStyle = FormBorderStyle.FixedDialog;
			MaximizeBox = false;
			MinimizeBox = true;
			try { Icon = Branding.AppIcon; }
			catch (Exception) { }

			LogoMark logo = new LogoMark();
			logo.SetBounds(24, 14, 64, 64);
			Label title = new Label();
			title.Text = "Venxer";
			title.Font = Theme.Title;
			title.ForeColor = Theme.Text;
			title.AutoSize = true;
			title.Location = new Point(96, 20);
			Label subtitle = new Label();
			subtitle.Text = "Plugins and patches for the Fluxer desktop app";
			subtitle.Font = Theme.Small;
			subtitle.ForeColor = Theme.Dim;
			subtitle.AutoSize = true;
			subtitle.Location = new Point(98, 56);

			card.BackColor = Theme.Card;
			card.SetBounds(28, 96, 464, 92);
			browse.Text = "Browse...";
			browse.Font = Theme.Body;
			browse.SetBounds(card.Width - 18 - 92, 30, 92, 32);
			card.Controls.Add(browse);

			primary.SetBounds(28, 212, 464, 48);
			uninstall.Text = "Uninstall";
			uninstall.Kind = ButtonKind.Danger;
			uninstall.SetBounds(340, 212, 152, 48);

			step.AutoSize = false;
			step.AutoEllipsis = true;
			step.Font = Theme.Body;
			step.SetBounds(28, 278, 464, 22);
			progress.SetBounds(28, 306, 464, 6);
			progress.Visible = false;

			details.Text = "Show details";
			details.Kind = ButtonKind.Link;
			details.Font = Theme.Small;
			details.SetBounds(28, 328, 120, 24);

			logCard.BackColor = Theme.Field;
			logCard.Radius = 10;
			logCard.SetBounds(28, 360, 464, 130);
			log.Multiline = true;
			log.ReadOnly = true;
			log.ScrollBars = ScrollBars.Vertical;
			log.BorderStyle = BorderStyle.None;
			log.Font = Theme.Mono;
			log.BackColor = Theme.Field;
			log.ForeColor = Color.FromArgb(205, 209, 218);
			log.SetBounds(12, 10, 440, 110);
			logCard.Controls.Add(log);
			logCard.Visible = false;

			hint.AutoSize = false;
			hint.Text = "Unofficial mod. Not affiliated with Fluxer.";
			hint.Font = Theme.Small;
			hint.ForeColor = Color.FromArgb(104, 110, 124);
			close.Text = "Close";
			close.Font = Theme.Body;

			Control[] all = new Control[] { logo, title, subtitle, card, primary, uninstall, step, progress, details, logCard, hint, close };
			foreach (Control control in all) Controls.Add(control);

			primary.Click += delegate { Run("install"); };
			uninstall.Click += delegate { Run("uninstall"); };
			close.Click += delegate { Close(); };
			browse.Click += delegate { Browse(); };
			details.Click += delegate { SetExpanded(!expanded); };
			log.HandleCreated += delegate { try { SetWindowTheme(log.Handle, "DarkMode_Explorer", null); } catch (Exception) { } };
			FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy) e.Cancel = true; };

			UpdateState(null, Theme.Dim);
		}

		protected override void OnHandleCreated(EventArgs e)
		{
			base.OnHandleCreated(e);
			// Dark title bar on Windows 10 (1809+) and 11. Harmless where it is not supported.
			try
			{
				int on = 1;
				if (DwmSetWindowAttribute(Handle, 20, ref on, 4) != 0) DwmSetWindowAttribute(Handle, 19, ref on, 4);
			}
			catch (Exception)
			{
			}
		}

		protected override void OnPaint(PaintEventArgs e)
		{
			base.OnPaint(e);
			using (Pen line = new Pen(Color.FromArgb(38, 40, 47)))
			{
				e.Graphics.DrawLine(line, 28, ClientSize.Height - 56, ClientSize.Width - 28, ClientSize.Height - 56);
			}
		}

		void SetExpanded(bool value)
		{
			expanded = value;
			details.Text = value ? "Hide details" : "Show details";
			LayoutAll();
		}

		void LayoutAll()
		{
			int height = expanded ? 570 : 420;
			ClientSize = new Size(520, height);
			logCard.Visible = expanded;
			int footer = height - 44;
			hint.SetBounds(28, footer + 7, 360, 20);
			close.SetBounds(412, footer, 80, 32);
			primary.Width = installed ? 300 : 464;
			uninstall.Visible = installed;
			Invalidate();
		}

		void UpdateState(string text, Color color)
		{
			found = !string.IsNullOrEmpty(resources) && Directory.Exists(resources);
			installed = found && Installer.IsInstalled(resources);
			if (text != null)
			{
				message = text;
				messageColor = color;
			}
			if (!found) card.Set(Theme.Danger, "Fluxer was not found", "Click Browse and pick Fluxer's \"resources\" folder.");
			else if (installed) card.Set(Theme.Success, "Venxer is installed", resources);
			else card.Set(Theme.Warning, "Venxer is not installed", resources);
			browse.Kind = found ? ButtonKind.Secondary : ButtonKind.Primary;
			primary.Kind = ButtonKind.Primary;
			primary.Text = busy ? "Working..." : installed ? "Repair" : "Install";
			primary.Enabled = found && !busy;
			uninstall.Enabled = installed && !busy;
			browse.Enabled = !busy;
			close.Enabled = !busy;
			step.Text = message != null ? message : "Fluxer is closed automatically. After a Fluxer update, run Install again.";
			step.ForeColor = message != null ? messageColor : Theme.Dim;
			progress.Visible = busy;
			progress.Active = busy;
			LayoutAll();
		}

		void Browse()
		{
			using (FolderBrowserDialog dialog = new FolderBrowserDialog())
			{
				dialog.Description = "Select the Fluxer \"resources\" folder (it contains app.asar)";
				if (dialog.ShowDialog(this) != DialogResult.OK) return;
				resources = dialog.SelectedPath;
				message = null;
				UpdateState(null, Theme.Dim);
			}
		}

		void Append(string line)
		{
			if (log.TextLength > 0) log.AppendText("\r\n");
			log.AppendText(line);
		}

		void Post(MethodInvoker action)
		{
			if (IsHandleCreated && !IsDisposed) BeginInvoke(action);
		}

		void Run(string command)
		{
			string target = resources;
			busy = true;
			log.Clear();
			UpdateState(command == "uninstall" ? "Removing Venxer..." : "Installing Venxer...", Theme.Text);
			Thread worker = new Thread(delegate()
			{
				bool ok = true;
				try
				{
					Installer.Perform(command, target, delegate(string line) { Post(delegate { Append(line); }); });
				}
				catch (Exception error)
				{
					ok = false;
					string text = "Failed: " + error.Message;
					Post(delegate { Append(text); });
				}
				Post(delegate
				{
					busy = false;
					if (ok) UpdateState(command == "uninstall" ? "Done. Fluxer is back to normal." : "Done. Start Fluxer, Venxer is in Settings.", Theme.Success);
					else
					{
						UpdateState("Something went wrong. See the details below.", Theme.Danger);
						SetExpanded(true);
					}
				});
			});
			worker.IsBackground = true;
			worker.Start();
		}
	}
}
