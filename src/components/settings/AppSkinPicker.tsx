import ThemeGallery from '../theme/ThemeGallery';

/**
 * Appearance Theme & Wallpaper Gallery in Settings → Appearance.
 * Hosts all 44+ AntiGem themes, 18 procedural scenic wallpapers, custom photo upload,
 * auto-rotate on launch, and custom JSON theme creator/importer.
 */
export default function AppSkinPicker() {
  return <ThemeGallery compactWallpaper />;
}
