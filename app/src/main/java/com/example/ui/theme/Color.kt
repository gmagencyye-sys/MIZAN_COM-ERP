package com.example.ui.theme

import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

// MIZANCOM ERP360 — Red & Gold Enterprise Palette (WCAG 2.2 AA Verified)
val MizanCrimsonPrimary = Color(0xFF881C2D)       // Imperial Burgundy (Light Primary, 9.33:1 on White)
val MizanCrimsonHover = Color(0xFF6B1221)         // Deep Burgundy Hover
val MizanCrimsonAccent = Color(0xFFB52A3B)        // Crimson Signal
val MizanCrimsonContainer = Color(0xFFFCEBEF)     // Soft Blush Container
val MizanOnCrimsonContainer = Color(0xFF540D19)   // High-Contrast Burgundy Ink

val MizanCoralDarkPrimary = Color(0xFFF06478)     // Coral Rose (Dark Primary, 5.18:1 on Dark Surface)
val MizanCrimsonDarkContainer = Color(0xFF5A1220) // Deep Burgundy Dark Container
val MizanOnCrimsonDarkContainer = Color(0xFFFFD9DF)

val MizanGoldAccent = Color(0xFFF2C14E)           // Sovereign Gold (5.56:1 on #881C2D, 9.54:1 on #1A222E)
val MizanGoldTextLight = Color(0xFF8A5E00)        // Burnished Gold Ink on Light (5.70:1 on White)
val MizanGoldContainerLight = Color(0xFFFEF5D6)
val MizanOnGoldContainerLight = Color(0xFF473000)
val MizanGoldContainerDark = Color(0xFF4A3405)

// Backward-compatible token aliases preserved so all existing screens/tests compile cleanly
val MizanTealPrimary = MizanCrimsonPrimary
val MizanTealDark = MizanCrimsonDarkContainer
val MizanTealLight = MizanCoralDarkPrimary
val MizanTealContainer = MizanCrimsonContainer
val MizanOnTealContainer = MizanOnCrimsonContainer

val MizanBrassSecondary = MizanGoldTextLight
val MizanBrassContainer = MizanGoldContainerLight
val MizanGoldTertiary = Color(0xFF9E4706)
val MizanGoldContainer = MizanGoldContainerLight

val MizanSurfaceLight = Color(0xFFF7F5F2)         // Warm Alabaster Canvas
val MizanSurfaceCardLight = Color(0xFFFFFFFF)     // Crisp White Card Surface
val MizanSurfaceVariantLight = Color(0xFFEFECE7)  // Warm Limestone Secondary
val MizanOutlineLight = Color(0xFFD4CFC7)
val MizanOnSurfaceLight = Color(0xFF1D2430)       // Deep Ink
val MizanOnSurfaceVariantLight = Color(0xFF525C6A)

val MizanSurfaceDark = Color(0xFF11161E)          // Obsidian Navy Canvas
val MizanSurfaceCardDark = Color(0xFF1A222E)      // Elevated Obsidian Surface
val MizanSurfaceVariantDark = Color(0xFF222D3C)   // Interactive Surface Variant
val MizanOutlineDark = Color(0xFF384558)
val MizanOnSurfaceDark = Color(0xFFF4F3F1)        // Crisp Ivory Text
val MizanOnSurfaceVariantDark = Color(0xFFB4BCC8)

@Immutable
data class MizanSemanticColors(
    val positive: Color,
    val positiveContainer: Color,
    val negative: Color,
    val negativeContainer: Color,
    val warning: Color,
    val warningContainer: Color,
    val info: Color,
    val infoContainer: Color
)

val LightMizanSemanticColors = MizanSemanticColors(
    positive = Color(0xFF117A4B),
    positiveContainer = Color(0xFFDCFCE7),
    negative = Color(0xFFD92D20),
    negativeContainer = Color(0xFFFEE4E2),
    warning = Color(0xFF9E4706),
    warningContainer = Color(0xFFFEF0C7),
    info = Color(0xFF1D5FA7),
    infoContainer = Color(0xFFEFF6FF)
)

val DarkMizanSemanticColors = MizanSemanticColors(
    positive = Color(0xFF34D399),
    positiveContainer = Color(0xFF113626),
    negative = Color(0xFFFF6B6B),
    negativeContainer = Color(0xFF491616),
    warning = Color(0xFFFBBF24),
    warningContainer = Color(0xFF3F2A07),
    info = Color(0xFF60A5FA),
    infoContainer = Color(0xFF152C4E)
)

val LocalMizanSemanticColors = staticCompositionLocalOf { LightMizanSemanticColors }

val MizanLightColorScheme = lightColorScheme(
    primary = MizanCrimsonPrimary,
    onPrimary = Color.White,
    primaryContainer = MizanCrimsonContainer,
    onPrimaryContainer = MizanOnCrimsonContainer,
    secondary = MizanGoldTextLight,
    onSecondary = Color.White,
    secondaryContainer = MizanGoldContainerLight,
    onSecondaryContainer = MizanOnGoldContainerLight,
    tertiary = MizanCrimsonAccent,
    onTertiary = Color.White,
    tertiaryContainer = MizanGoldContainerLight,
    onTertiaryContainer = MizanOnGoldContainerLight,
    background = MizanSurfaceLight,
    onBackground = MizanOnSurfaceLight,
    surface = MizanSurfaceCardLight,
    onSurface = MizanOnSurfaceLight,
    surfaceVariant = MizanSurfaceVariantLight,
    onSurfaceVariant = MizanOnSurfaceVariantLight,
    outline = MizanOutlineLight,
    outlineVariant = Color(0xFFE6E2DB),
    error = Color(0xFFD92D20),
    onError = Color.White,
    errorContainer = Color(0xFFFEE4E2),
    onErrorContainer = Color(0xFF6B110B)
)

val MizanDarkColorScheme = darkColorScheme(
    primary = MizanCoralDarkPrimary,
    onPrimary = Color(0xFF1D070B),
    primaryContainer = MizanCrimsonDarkContainer,
    onPrimaryContainer = MizanOnCrimsonDarkContainer,
    secondary = MizanGoldAccent,
    onSecondary = Color(0xFF281C00),
    secondaryContainer = MizanGoldContainerDark,
    onSecondaryContainer = MizanGoldContainerLight,
    tertiary = MizanGoldAccent,
    onTertiary = Color(0xFF281C00),
    tertiaryContainer = MizanCrimsonDarkContainer,
    onTertiaryContainer = MizanGoldContainerLight,
    background = MizanSurfaceDark,
    onBackground = MizanOnSurfaceDark,
    surface = MizanSurfaceCardDark,
    onSurface = MizanOnSurfaceDark,
    surfaceVariant = MizanSurfaceVariantDark,
    onSurfaceVariant = MizanOnSurfaceVariantDark,
    outline = MizanOutlineDark,
    outlineVariant = Color(0xFF293444),
    error = Color(0xFFFF6B6B),
    onError = Color(0xFF3E0909),
    errorContainer = Color(0xFF491616),
    onErrorContainer = Color(0xFFFFD9D9)
)
