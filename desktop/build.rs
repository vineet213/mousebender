fn main() {
    // Naming the commands here means a window can only call the ones its capability file lists.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["act", "power", "status", "report"])),
    )
    .expect("build script");
}
