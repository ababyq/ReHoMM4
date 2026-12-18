package games.hazzard.heroes4;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

// The map editor (编辑器): the HTML page in the app's assets (editor/: a Canvas drawing the map
// and its objects, with the scenario rules next to it) in a WebView, over the game. HeroesActivity's
// h4OpenEditor: the main menu's ✎ button (menu_button_drawn.cpp). It lists the game's own maps
// (game/maps, the game's maps' folder) and the player's (the maps' folder the game lists under
// New game > Scenario: player/data/h4/install/maps, where the random map generator also saves) and
// saves the edited scenario in its own subfolder there (SAVE_FOLDER: the game lists every folder of
// the maps' folder, so the player's own scenarios sit together in one place in its list, not
// among the game's maps). Scenarios saved before that folder existed are moved into it.
//
// The page (editor/js/app.js's bridge) calls window.H4E.post(id, method, argsJson) on the
// WebView's JavaBridge thread and is answered on the UI thread with
// window.__h4eResolve(id, ok, payload):
//   listMaps {}                                    -> {maps: [{name, path, builtin, size, sub}]}
//   readFile {path}                                -> {bytes: base64}
//   saveMap  {name, bytes: base64, overwrite}      -> {ok, path, name} | {exists: true} | error
//   exit     {}
// Campaign containers (several maps in one file: bytes[14] != 0) are left out of the list.
public class EditorActivity extends Activity {
    // The player's own scenarios: <player's maps>/My Maps/. The game's scenario list shows it as a
    // folder (letters first, so before the game's Chinese folders), so the edited maps are found in
    // one place. Its name is ASCII: the game reads the folder names as its own (GBK) bytes and the
    // Java side writes UTF-8, so a Chinese folder made here would show as mojibake in the game (the
    // game's own Chinese folders are GBK bytes from its data, which Java cannot even open).
    private static final String SAVE_FOLDER = "My Maps";
    private static final String[] EARLIER_FOLDERS = {"自创剧本"};  // (UTF-8 folders of earlier builds)
    private WebView web;
    private File builtinDir;  // the game's maps (game/maps)
    private File userDir;     // the player's maps (player/data/h4/install/maps)
    private File ownDir;      // the player's own scenarios (player's maps/My Maps)

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        File ext = getExternalFilesDir(null);
        if (ext == null) ext = getFilesDir();  // (as HeroesActivity.filesRoot)
        builtinDir = new File(ext, "game/maps");
        userDir = new File(ext, "player/data/h4/install/maps");
        ownDir = new File(userDir, SAVE_FOLDER);
        userDir.mkdirs();
        ownDir.mkdirs();
        migrateOwnMaps();

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);  // the page, its scripts and the data are the app's own assets
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        web.setBackgroundColor(0xFF12141C);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;  // the editor never leaves its page
            }
        });
        web.addJavascriptInterface(new Bridge(), "H4E");
        final FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF12141C);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                                                       ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                                                        ViewGroup.LayoutParams.MATCH_PARENT));
        web.setOnApplyWindowInsetsListener((v, insets) -> {
            final int ime = Build.VERSION.SDK_INT >= 30
                    ? insets.getInsets(WindowInsets.Type.ime()).bottom
                    : insets.getSystemWindowInsetBottom();
            final ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
            if (lp.bottomMargin != ime) {
                lp.bottomMargin = ime;
                v.setLayoutParams(lp);
            }
            return insets;
        });
        // Full screen like the game: from Android 15 the window is edge-to-edge and the system
        // bars would cover the page's toolbar; hide them (a swipe from the edge shows them for a
        // moment). The keyboard still shrinks the page: its height is taken off the bottom.
        // (After setContentView: the decor view, which holds the insets controller, exists then.)
        final Window win = getWindow();
        final View decor = win.getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            win.setDecorFitsSystemWindows(false);
            final WindowInsetsController c = decor.getWindowInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            decor.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
        web.loadUrl("file:///android_asset/editor/index.html");
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && Build.VERSION.SDK_INT >= 30) {
            final WindowInsetsController c = getWindow().getDecorView().getWindowInsetsController();
            if (c != null) c.hide(WindowInsets.Type.systemBars());
        }
    }

    // The system's back button/gesture: the page asks whether to leave (its unsaved-changes
    // question: window.__h4eBack in editor/js/app.js); it answers through the exit bridge call.
    @Override
    public void onBackPressed() {
        final WebView w = web;
        if (w == null) {
            super.onBackPressed();
            return;
        }
        w.evaluateJavascript(
                "(function(){ if (window.__h4eBack) { window.__h4eBack(); return 1; } return 0; })()",
                value -> {
                    if ("0".equals(value) && web != null) finish();
                });
    }

    @Override
    protected void onDestroy() {
        final WebView w = web;
        web = null;
        if (w != null) {
            w.removeJavascriptInterface("H4E");
            w.destroy();
        }
        super.onDestroy();
    }

    // ---- the page's calls (the WebView's JavaBridge thread: files here, the UI thread answers)

    private final class Bridge {
        @JavascriptInterface
        public void post(final int id, final String method, final String argsJson) {
            boolean ok = true;
            JSONObject payload = new JSONObject();
            try {
                final JSONObject args = (argsJson == null || argsJson.isEmpty())
                        ? new JSONObject() : new JSONObject(argsJson);
                if ("listMaps".equals(method)) payload = listMaps();
                else if ("readFile".equals(method)) payload = readFile(args);
                else if ("saveMap".equals(method)) payload = saveMap(args);
                else if ("testMap".equals(method)) payload = testMap(args);
                else if ("exit".equals(method)) payload = new JSONObject().put("ok", true);
                else throw new Exception("未知操作: " + method);
            } catch (Exception e) {
                ok = false;
                payload = new JSONObject();
                try {
                    payload.put("error", Message(e));
                } catch (Exception ignored) {
                    // (an empty payload still rejects the call)
                }
            }
            final boolean fok = ok;
            final JSONObject fpayload = payload;
            final String fmethod = method;
            final WebView w = web;
            if (w == null) return;
            w.post(() -> {
                if (web == null) return;
                web.evaluateJavascript("window.__h4eResolve && window.__h4eResolve(" + id + ","
                                       + (fok ? "true" : "false") + "," + fpayload + ")", null);
                if ("exit".equals(fmethod)) {
                    web.postDelayed(() -> {
                        if (!isFinishing()) finish();
                    }, 30);
                }
            });
        }
    }

    private static String Message(Exception e) {
        final String m = e.getMessage();
        return (m == null || m.isEmpty()) ? e.getClass().getSimpleName() : m;
    }

    // ---- maps

    private JSONObject listMaps() throws Exception {
        final JSONArray maps = new JSONArray();
        final List<File> builtin = new ArrayList<>();
        final List<File> user = new ArrayList<>();
        migrateOwnMaps();
        collect(builtinDir, builtin, 0);
        collect(userDir, user, 0);
        // The game's own maps by folder (its folders, then the names); the player's newest first.
        Collections.sort(builtin, (a, b) -> a.getAbsolutePath().compareTo(b.getAbsolutePath()));
        Collections.sort(user, (a, b) -> {
            final int c = Long.compare(b.lastModified(), a.lastModified());
            return c != 0 ? c : a.getName().compareTo(b.getName());
        });
        addMaps(builtin, builtinDir, true, maps);
        addMaps(user, userDir, false, maps);
        return new JSONObject().put("maps", maps);
    }

    // Earlier builds saved straight into the player's maps' folder or into a folder of their own;
    // move those scenarios into ownDir (the game's list shows it as one folder named My Maps). A
    // name already in ownDir stays where it is.
    private void migrateOwnMaps() {
        if (ownDir == null || !ownDir.isDirectory()) return;
        for (String older : EARLIER_FOLDERS) {
            final File dir = new File(userDir, older);
            final File[] fs = dir.isDirectory() ? dir.listFiles() : null;
            if (fs == null) continue;
            for (File f : fs) {
                if (f.isDirectory() || !f.getName().toLowerCase(Locale.ROOT).endsWith(".h4c")) continue;
                final File dst = new File(ownDir, f.getName());
                if (!dst.exists() && !f.renameTo(dst)) Log.w("H4Editor", "move " + f.getName() + " failed");
            }
            final String[] left = dir.list();
            if (left != null && left.length == 0 && !dir.delete()) Log.w("H4Editor", "remove " + older + " failed");
        }
        final File[] fs = userDir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (f.isDirectory() || f.getName().startsWith(".")) continue;
            if (!f.getName().toLowerCase(Locale.ROOT).endsWith(".h4c") || IsCampaign(f)) continue;
            final File dst = new File(ownDir, f.getName());
            if (dst.exists()) continue;
            if (!f.renameTo(dst)) Log.w("H4Editor", "move " + f.getName() + " failed");
        }
    }

    private static void collect(File dir, List<File> out, int depth) {
        if (dir == null || depth > 4) return;
        final File[] fs = dir.listFiles();
        if (fs == null) return;
        for (File f : fs) {
            final String n = f.getName();
            if (n.startsWith(".")) continue;
            if (f.isDirectory()) {
                collect(f, out, depth + 1);
            } else if (n.toLowerCase(Locale.ROOT).endsWith(".h4c") && !IsCampaign(f)) {
                out.add(f);
            }
        }
    }

    private static void addMaps(List<File> files, File root, boolean builtin, JSONArray maps)
            throws Exception {
        final String rootPath = root.getAbsolutePath();
        for (File f : files) {
            final String n = f.getName();
            final String abs = f.getAbsolutePath();
            final String rel = abs.startsWith(rootPath + File.separator)
                    ? abs.substring(rootPath.length() + 1) : n;
            final int slash = rel.lastIndexOf('/');
            final JSONObject m = new JSONObject();
            m.put("name", n.substring(0, n.length() - 4));
            m.put("path", abs);
            m.put("builtin", builtin);
            m.put("size", f.length());
            m.put("sub", slash > 0 ? rel.substring(0, slash) : "");
            maps.put(m);
        }
    }

    // A campaign container (several maps in one file; the editor handles one scenario): the
    // container is "H4CAMPAIGN", its version, then a flag byte (0: a scenario, else a campaign).
    private static boolean IsCampaign(File f) {
        if (f.length() < 15) return false;
        final byte[] b = new byte[15];
        try (FileInputStream in = new FileInputStream(f)) {
            int got = 0;
            while (got < 15) {
                final int r = in.read(b, got, 15 - got);
                if (r < 0) return false;
                got += r;
            }
        } catch (IOException e) {
            return false;
        }
        final String magic = "H4CAMPAIGN";
        for (int i = 0; i < 10; i++) {
            if (b[i] != (byte) magic.charAt(i)) return false;
        }
        return b[14] != 0;
    }

    // Only the game's maps and the player's maps' .h4c files may be read.
    private File allowed(String path) throws Exception {
        if (path == null || path.isEmpty()) throw new Exception("没有文件路径");
        final File f = new File(path).getCanonicalFile();
        final String p = f.getPath();
        final String b = builtinDir.getCanonicalPath(), u = userDir.getCanonicalPath();
        if (!p.startsWith(b + File.separator) && !p.startsWith(u + File.separator)) {
            throw new Exception("路径不在地图目录里");
        }
        if (!p.toLowerCase(Locale.ROOT).endsWith(".h4c")) throw new Exception("不是 .h4c 文件");
        if (!f.isFile()) throw new Exception("地图文件不存在");
        return f;
    }

    private JSONObject readFile(JSONObject args) throws Exception {
        final File f = allowed(args.optString("path", ""));
        final byte[] data;
        try (FileInputStream in = new FileInputStream(f)) {
            final ByteArrayOutputStream out = new ByteArrayOutputStream((int) Math.max(16, f.length()));
            final byte[] buf = new byte[65536];
            for (int r; (r = in.read(buf)) > 0; ) out.write(buf, 0, r);
            data = out.toByteArray();
        }
        return new JSONObject().put("bytes", Base64.encodeToString(data, Base64.NO_WRAP));
    }

    private JSONObject saveMap(JSONObject args) throws Exception {
        final String name = SafeName(args.optString("name", ""));
        if (name.isEmpty()) throw new Exception("文件名不能为空");
        final String b64 = args.optString("bytes", "");
        if (b64.isEmpty()) throw new Exception("没有地图数据");
        final byte[] data;
        try {
            data = Base64.decode(b64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            throw new Exception("地图数据格式不对");
        }
        final boolean overwrite = args.optBoolean("overwrite", false);
        if (!ownDir.isDirectory() && !ownDir.mkdirs()) throw new Exception("无法创建地图目录");
        final File target = new File(ownDir, name + ".h4c");
        if (target.exists() && !overwrite) return new JSONObject().put("exists", true);
        final File tmp = new File(ownDir, "." + name + ".h4c.tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(data);
        }
        if (!tmp.renameTo(target)) {
            tmp.delete();
            throw new Exception("无法写入地图文件");
        }
        return new JSONObject().put("ok", true).put("path", target.getAbsolutePath()).put("name", name);
    }

    // ▶ 测试: the map (already saved in My Maps by the page) is started in the game: the app
    // restarts in a fresh process with --test-map=<name>, which the game's own New Game > Scenario
    // flow plays (resolution.cpp: TestMapTick), so the map is tested by the real game code.
    private JSONObject testMap(JSONObject args) throws Exception {
        final String name = SafeName(args.optString("name", ""));
        if (name.isEmpty()) throw new Exception("文件名不能为空");
        final File target = new File(ownDir, name + ".h4c");
        if (!target.isFile()) throw new Exception("My Maps 里还没有 " + name + ".h4c，先保存");
        final String arg = "--test-map=" + name;
        Log.i("H4Editor", "testMap " + arg);
        final WebView w = web;
        if (w != null) {
            w.postDelayed(new Runnable() {
                @Override
                public void run() {
                    Intent i = new Intent(EditorActivity.this, RestartActivity.class);
                    i.putExtra("pid", android.os.Process.myPid());
                    i.putExtra("args", arg);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                    finish();
                }
            }, 450);  // the toast and the answer get out first
        }
        return new JSONObject().put("ok", true).put("name", name);
    }

    // A file name for the maps' folder: no path separators or other characters the file system
    // refuses, no ".h4c" (put back on saving), no leading dot; at most 80 characters.
    private static String SafeName(String s) {
        String n = s == null ? "" : s.trim();
        n = n.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (n.toLowerCase(Locale.ROOT).endsWith(".h4c")) n = n.substring(0, n.length() - 4);
        n = n.trim();
        while (n.startsWith(".")) n = n.substring(1);
        if (n.length() > 80) n = n.substring(0, 80).trim();
        return n;
    }
}
