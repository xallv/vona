using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyTitle("Vona")]
[assembly: System.Reflection.AssemblyProduct("Vona")]
sealed class VonaWindow : Form {
    const string Home = "http://127.0.0.1:38766/";
    readonly WebView2 view = new WebView2();
    readonly string folder = AppDomain.CurrentDomain.BaseDirectory;
    Process server;
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr LoadImage(IntPtr instance,string path,uint kind,int w,int h,uint flags);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,int message,IntPtr wparam,IntPtr lparam);
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd,int attr,ref int value,int size);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    readonly IntPtr[] icons=new IntPtr[2];

    [STAThread]
    static void Main(){
        bool first;
        using(var mutex=new Mutex(true,@"Local\Vona.Desktop.2",out first)){
            if(!first)return;
            SetProcessDpiAwarenessContext(new IntPtr(-4));
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new VonaWindow());
        }
    }
    public VonaWindow(){
        Text="Vona";
        BackColor=Color.FromArgb(15,16,17);
        FormBorderStyle=FormBorderStyle.None;
        StartPosition=FormStartPosition.CenterScreen;
        MinimumSize=new Size(650,485);
        var bounds=Screen.FromPoint(Cursor.Position).WorkingArea;
        Size=new Size(Math.Min(1220,bounds.Width),Math.Min(820,bounds.Height));
        Padding=Padding.Empty;
        view.DefaultBackgroundColor=BackColor;
        view.Dock=DockStyle.Fill;
        Controls.Add(view);
        // Extend WebView2 over the entire client area, including the resize handles.
    }
    protected override CreateParams CreateParams{
        get{var p=base.CreateParams;p.Style|=0x40000|0x10000|0x20000|0x80000;return p;}
    }
    protected override void WndProc(ref Message m){
        if(m.Msg==0x83){m.Result=IntPtr.Zero;return;}
        if(m.Msg==0x84 && WindowState==FormWindowState.Normal){
            var p=PointToClient(Cursor.Position);
            int x=p.X<5?-1:p.X>=ClientSize.Width-5?1:0;
            int y=p.Y<5?-1:p.Y>=ClientSize.Height-5?1:0;
            if(x!=0||y!=0){m.Result=(IntPtr)(y<0?(x<0?13:x>0?14:12):y>0?(x<0?16:x>0?17:15):x<0?10:11);return;}
        }
        base.WndProc(ref m);
        if(m.Msg==0x02E0)SetIcons();
    }
    protected override void OnSizeChanged(EventArgs e){
        base.OnSizeChanged(e);
        UpdateCorners();
    }
    void UpdateCorners(){
        if(!IsHandleCreated || WindowState==FormWindowState.Minimized)return;
        if(WindowState==FormWindowState.Maximized){Region=null;return;}
        int d=Math.Min(Math.Min(Width,Height),36*GetDpiForWindow(Handle)/96);
        if(d<=0)return;
        using(var path=new System.Drawing.Drawing2D.GraphicsPath()){
            path.AddArc(0,0,d,d,180,90);
            path.AddArc(Width-d,0,d,d,270,90);
            path.AddArc(Width-d,Height-d,d,d,0,90);
            path.AddArc(0,Height-d,d,d,90,90);
            path.CloseFigure();
            Region=new Region(path);
        }
    }
    void SetIcons(){
        int dpi=GetDpiForWindow(Handle);
        for(int i=0;i<2;i++){
            int n=(i==0?16:32)*dpi/96;
            var h=LoadImage(IntPtr.Zero,Path.Combine(folder,"dist","Vona.ico"),1,n,n,0x10);
            if(h==IntPtr.Zero)continue;
            SendMessage(Handle,0x80,(IntPtr)i,h);
            if(icons[i]!=IntPtr.Zero)DestroyIcon(icons[i]);
            icons[i]=h;
        }
    }
    protected override async void OnShown(EventArgs e){
        base.OnShown(e);
        UpdateCorners();
        int noBorder=-2, dark=1;
        DwmSetWindowAttribute(Handle,20,ref dark,sizeof(int));
        DwmSetWindowAttribute(Handle,34,ref noBorder,sizeof(int));
        SetIcons();
        try{
            string runtime=Path.Combine(folder,"runtime","node.exe");
#if !DISTRIBUTION
            if(!File.Exists(runtime))runtime="node.exe";
#endif
            var info=new ProcessStartInfo(runtime,"server.js --native"){
                WorkingDirectory=folder,UseShellExecute=false,CreateNoWindow=true,
                RedirectStandardInput=true,RedirectStandardOutput=true
            };
            info.EnvironmentVariables.Remove("NODE_OPTIONS");
            info.EnvironmentVariables.Remove("NODE_PATH");
            server=Process.Start(info);
            var ready=server.StandardOutput.ReadLineAsync();
            var root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Vona","Desktop");
            var env=await CoreWebView2Environment.CreateAsync(null,root);
            await view.EnsureCoreWebView2Async(env);
            if(await Task.WhenAny(ready,Task.Delay(10000))!=ready || await ready!="ready")
                throw new Exception("Vona could not start its local server.");
            var web=view.CoreWebView2;
            web.Settings.IsNonClientRegionSupportEnabled=true;
            web.Settings.IsStatusBarEnabled=false;
            web.Settings.AreDefaultContextMenusEnabled=false;
            web.Settings.AreHostObjectsAllowed=false;
            web.NavigationStarting+=(s,a)=>{a.Cancel=a.Uri!=Home;};
            web.NewWindowRequested+=(s,a)=>{
                a.Handled=true;
                Uri url;
                if(Uri.TryCreate(a.Uri,UriKind.Absolute,out url)&&url.Scheme=="https"&&a.IsUserInitiated)
                    Process.Start(new ProcessStartInfo(url.AbsoluteUri){UseShellExecute=true});
            };
            web.WebMessageReceived+=(s,a)=>{
                if(a.Source!=Home)return;
                int edge;
                if(Int32.TryParse(a.WebMessageAsJson,out edge) && edge>=1 && edge<=8 && WindowState==FormWindowState.Normal){
                    BeginInvoke(new Action(delegate{
                        ReleaseCapture();
                        SendMessage(Handle,0x112,(IntPtr)(0xF000+edge),IntPtr.Zero);
                    }));
                    return;
                }
                switch(a.WebMessageAsJson){
                    case "\"close\"": BeginInvoke(new Action(Close));break;
                    case "\"min\"": WindowState=FormWindowState.Minimized;break;
                    case "\"max\"":
                        MaximizedBounds=Screen.FromHandle(Handle).WorkingArea;
                        WindowState=WindowState==FormWindowState.Maximized?FormWindowState.Normal:FormWindowState.Maximized;break;
                }
            };
            web.Navigate(Home);
        }catch(Exception ex){
            if(!IsDisposed){MessageBox.Show(ex.Message,"Vona");Close();}
        }
    }
    protected override void OnFormClosed(FormClosedEventArgs e){
        if(server!=null){server.StandardInput.Close();server.Dispose();}
        base.OnFormClosed(e);
        foreach(var icon in icons)if(icon!=IntPtr.Zero)DestroyIcon(icon);
    }
}
