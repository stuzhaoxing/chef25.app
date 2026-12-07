package com.chef25.mobile.nodespike;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Scanner;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;

final class TavernRuntime {
    interface Listener {
        void onReady();
        void onFailure(String reason);
    }

    // Node can only start once per process, including across Activity recreation.
    static final TavernRuntime INSTANCE = new TavernRuntime();
    private static final String TAG = "Chef25NodeSpike";
    private static final String RUNTIME_ZIP = "nodejs-project.zip";
    private static final String POCKET_ZIP = "pocket-tavern.zip";
    private static final String POCKET_TAVERN = "SillyTavern-PocketTavern";
    private static final String GLOBAL_EXTENSIONS = "public/scripts/extensions/third-party";
    private static final String RUNTIME_MARKER = "chef25-runtime-version.txt";
    private static final String RUNTIME_VERSION =
        "SillyTavern-1.19.0-nodejs-24.22.1-chef25-runtime-v3";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ArrayList<Listener> listeners = new ArrayList<>();
    private boolean started;
    private boolean ready;
    private String failure;

    private TavernRuntime() {}

    void attach(Context app, Listener listener) {
        listeners.add(listener);
        if (failure != null) {
            listener.onFailure(failure);
        } else if (ready) {
            listener.onReady();
        } else if (!started) {
            started = true;
            new Thread(() -> prepare(app), "Chef25 startup").start();
        }
    }

    void detach(Listener listener) {
        listeners.remove(listener);
    }

    private static native int startNodeWithArguments(String[] arguments, String nodePath);

    private void prepare(Context app) {
        try {
            System.loadLibrary("native-lib");
            System.loadLibrary("node");
            File projectDirectory = new File(app.getFilesDir(), "sillytavern");
            File dataDirectory = new File(app.getFilesDir(), "chef25-data");
            ensureDirectory(dataDirectory);
            ensureRuntimeExtracted(app, projectDirectory);
            installPocketTavern(app, projectDirectory);

            File server = new File(projectDirectory, "server.js");
            File bootstrap = new File(
                projectDirectory,
                ".chef25-runtime/WebAssemblyTiktokenBootstrap.cjs"
            );
            File config = new File(dataDirectory, "config.yaml");
            if (!server.isFile() || !bootstrap.isFile()) {
                throw new IOException("Packaged SillyTavern runtime is incomplete");
            }

            String[] arguments = {
                "node",
                "--require",
                bootstrap.getAbsolutePath(),
                server.getAbsolutePath(),
                "--port=8123",
                "--enableIPv4=true",
                "--enableIPv6=false",
                "--listen=false",
                "--browserLaunchEnabled=false",
                "--whitelist=false",
                "--configPath=" + config.getAbsolutePath(),
                "--dataRoot=" + dataDirectory.getAbsolutePath(),
            };
            Thread node = new Thread(() -> {
                try {
                    int result = startNodeWithArguments(arguments, app.getFilesDir().getAbsolutePath());
                    fail("Node.js 已退出：" + result);
                } catch (Throwable error) {
                    Log.e(TAG, "Node runtime failed", error);
                    fail("Node.js 启动失败：" + error.getMessage());
                }
            }, "Chef25 Node.js");
            node.start();
            for (int attempt = 0; attempt < 240 && node.isAlive(); attempt++) {
                if (isListening()) {
                    main.post(() -> {
                        if (failure != null) return;
                        ready = true;
                        for (Listener listener : listeners) listener.onReady();
                    });
                    return;
                }
                Thread.sleep(500);
            }
            if (node.isAlive()) fail("等待酒馆启动超时。");
        } catch (Exception | LinkageError error) {
            Log.e(TAG, "Runtime preparation failed", error);
            fail("酒馆启动失败：" + error.getMessage());
        }
    }

    private boolean isListening() throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(
            "http://127.0.0.1:8123/version"
        ).openConnection();
        try {
            connection.setConnectTimeout(1000);
            connection.setReadTimeout(1000);
            if (connection.getResponseCode() != 200) return false;
            try (Scanner response = new Scanner(connection.getInputStream(), "UTF-8")) {
                return response.findWithinHorizon("SillyTavern:1\\.19\\.0:", 4096) != null;
            }
        } catch (IOException ignored) {
            // Node may still be starting or compiling the frontend.
            return false;
        } finally {
            connection.disconnect();
        }
    }

    private void fail(String message) {
        main.post(() -> {
            if (failure != null) return;
            failure = message;
            for (Listener listener : listeners) listener.onFailure(message);
        });
    }

    private void installPocketTavern(Context app, File projectDirectory) throws IOException {
        File extensions = new File(projectDirectory, "public/scripts/extensions");
        File previousLayout = new File(extensions, "chef25-mobile-layout");
        // This was a Chef25 system extension. Third-party installs live in a separate directory.
        if (previousLayout.isDirectory() && !isSymlink(previousLayout)) {
            for (String name : new String[]{"manifest.json", "style.css"}) {
                File owned = new File(previousLayout, name);
                if (owned.isFile() && !owned.delete()) throw new IOException("Could not retire " + name);
            }
            previousLayout.delete(); // Only removes the directory if it is now empty.
        }

        File globalExtensions = new File(projectDirectory, GLOBAL_EXTENSIONS);
        ensureDirectory(globalExtensions);
        File destination = new File(globalExtensions, POCKET_TAVERN);
        File stamp = new File(destination, ".chef25-package");
        // Leave manually installed copies alone. A user-local copy takes precedence in SillyTavern.
        if (isSymlink(destination) || (destination.exists() && !stamp.isFile())) return;
        String packageId;
        try (ZipFile apk = new ZipFile(app.getApplicationInfo().sourceDir)) {
            ZipEntry entry = apk.getEntry("assets/" + POCKET_ZIP);
            if (entry == null) throw new IOException("Pocket Tavern missing from APK");
            packageId = Long.toString(entry.getCrc());
        }
        if (stamp.isFile() && packageId.equals(readSmallText(stamp))) return;

        File staged = new File(projectDirectory, ".chef25-runtime/pocket-tavern.staging");
        deleteRecursively(staged, null);
        ensureDirectory(staged);
        extractArchive(app, POCKET_ZIP, staged);
        try (FileOutputStream output = new FileOutputStream(new File(staged, stamp.getName()))) {
            output.write(packageId.getBytes(StandardCharsets.UTF_8));
        }
        // Keep the ownership stamp intact until the new tree is ready, including across interruptions.
        File previous = new File(projectDirectory, ".chef25-runtime/pocket-tavern.previous");
        deleteRecursively(previous, null);
        if (destination.exists() && !destination.renameTo(previous)) {
            throw new IOException("Could not replace the bundled Pocket Tavern");
        }
        if (!staged.renameTo(destination)) throw new IOException("Could not install Pocket Tavern");
        deleteRecursively(previous, null);
    }

    private void ensureRuntimeExtracted(Context app, File destination) throws IOException {
        File marker = new File(destination, RUNTIME_MARKER);
        if (
            new File(destination, "server.js").isFile()
                && marker.isFile()
                && RUNTIME_VERSION.equals(readSmallText(marker).trim())
        ) {
            Log.i(TAG, "Using existing extracted runtime");
            return;
        }

        Log.i(TAG, "Extracting packaged SillyTavern runtime");
        // Global extensions may have been installed manually through the Tavern UI.
        deleteRecursively(destination, new File(destination, GLOBAL_EXTENSIONS));
        ensureDirectory(destination);

        extractArchive(app, RUNTIME_ZIP, destination);

        try (FileOutputStream output = new FileOutputStream(marker)) {
            output.write(RUNTIME_VERSION.getBytes(StandardCharsets.UTF_8));
        }
    }

    private void extractArchive(Context app, String asset, File destination) throws IOException {
        try (
            InputStream raw = app.getAssets().open(asset);
            ZipInputStream zip = new ZipInputStream(new BufferedInputStream(raw))
        ) {
            ZipEntry entry;
            byte[] buffer = new byte[65536];
            while ((entry = zip.getNextEntry()) != null) {
                File target = safeResolvedChild(destination, entry.getName());
                if (entry.isDirectory()) {
                    ensureDirectory(target);
                } else {
                    File parent = target.getParentFile();
                    if (parent != null) {
                        ensureDirectory(parent);
                    }
                    try (FileOutputStream output = new FileOutputStream(target)) {
                        int count;
                        while ((count = zip.read(buffer)) != -1) {
                            output.write(buffer, 0, count);
                        }
                    }
                }
                zip.closeEntry();
            }
        }
    }

    private void ensureDirectory(File directory) throws IOException {
        if (!directory.isDirectory() && !directory.mkdirs()) {
            throw new IOException("Could not create directory: " + directory);
        }
    }

    private File safeResolvedChild(File root, String entryName) throws IOException {
        File target = new File(root, entryName).getCanonicalFile();
        if (!target.getPath().startsWith(root.getCanonicalPath() + File.separator)) {
            throw new IOException("Unsafe archive entry: " + entryName);
        }
        return target;
    }

    private String readSmallText(File file) throws IOException {
        byte[] bytes = new byte[1024];
        try (InputStream input = new java.io.FileInputStream(file)) {
            int count = input.read(bytes);
            return count <= 0 ? "" : new String(bytes, 0, count, StandardCharsets.UTF_8);
        }
    }

    private boolean isSymlink(File file) throws IOException {
        File resolvedParent = new File(file.getParentFile().getCanonicalFile(), file.getName());
        return !resolvedParent.equals(file.getCanonicalFile());
    }

    private void deleteRecursively(File file, File keep) throws IOException {
        if (file.equals(keep)) return;
        if (!isSymlink(file)) {
            if (!file.exists()) return;
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) deleteRecursively(child, keep);
            }
        }
        if (keep != null && keep.getPath().startsWith(file.getPath() + File.separator)) return;
        if (!file.delete()) throw new IOException("Could not delete: " + file);
    }
}
