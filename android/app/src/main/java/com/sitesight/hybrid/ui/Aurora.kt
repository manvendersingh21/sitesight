package com.sitesight.hybrid.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AcUnit
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.Celebration
import androidx.compose.material.icons.rounded.Park
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CardColors
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.material3.Text
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

object AuroraPalette {
    val BaseTop = Color(0xFFF9FBFA)
    val BaseBottom = Color(0xFFFFFFFF)
    val Frost = Color.White.copy(alpha = 0.88f)
    val FrostBar = Color.White.copy(alpha = 0.8f)
    val FrostBorder = Color.White.copy(alpha = 0.6f)
    val PrimaryGradient = listOf(SiteSightColors.EmeraldBright, SiteSightColors.Emerald)
    val VioletGradient = listOf(SiteSightColors.Violet, SiteSightColors.Amber)
    val HeadlineGradient = listOf(SiteSightColors.EmeraldBright, SiteSightColors.Violet, SiteSightColors.Emerald)
    val DisabledGradient = listOf(Color(0xFFABA1A1), Color(0xFFBCB3B3))
}

private data class AuroraBlob(
    val color: Color,
    val anchorX: Float,
    val anchorY: Float,
    val radius: Float,
    val driftX: Float,
    val driftY: Float,
    val periodMs: Int,
    val alpha: Float,
)

private val auroraBlobs = listOf(
    AuroraBlob(SiteSightColors.EmeraldBright, 0.12f, 0.10f, 0.85f, 0.10f, 0.06f, 21_000, 0.42f),
    AuroraBlob(SiteSightColors.Coral, 0.92f, 0.22f, 0.80f, 0.08f, 0.08f, 24_000, 0.40f),
    AuroraBlob(SiteSightColors.Violet, 0.80f, 0.78f, 0.90f, 0.10f, 0.05f, 27_000, 0.38f),
    AuroraBlob(SiteSightColors.Amber, 0.05f, 0.62f, 0.70f, 0.07f, 0.07f, 23_000, 0.32f),
    AuroraBlob(SiteSightColors.Coral, 0.48f, 0.98f, 0.65f, 0.09f, 0.04f, 29_000, 0.26f),
)

@Composable
private fun rememberLoopPhases(
    periodsMs: List<Int>,
    reduced: Boolean,
    from: Float,
    to: Float,
    repeatMode: RepeatMode,
    label: String,
): List<State<Float>> {
    if (reduced) {
        return remember(periodsMs) { periodsMs.map { FixedPhase((from + to) / 2f) } }
    }
    val transition = rememberInfiniteTransition(label = label)
    return periodsMs.mapIndexed { index, period ->
        transition.animateFloat(
            initialValue = from,
            targetValue = to,
            animationSpec = infiniteRepeatable(tween(period, easing = LinearEasing), repeatMode),
            label = "$label$index",
        )
    }
}

private class FixedPhase(override val value: Float) : State<Float>

private data class SnowFlake(val x: Float, val loops: Int, val radiusDp: Float, val swayDp: Float, val phase: Float)

private val snowFlakes = List(46) { index ->
    val seed = index.toFloat()
    SnowFlake(
        x = (seed * 0.618034f) % 1f,
        loops = 2 + index % 3,
        radiusDp = 1.3f + ((seed * 0.73f) % 1f) * 2.2f,
        swayDp = 8f + ((seed * 0.29f) % 1f) * 18f,
        phase = (seed * 0.91f) % 1f,
    )
}

private val SnowColor = Color(0xFFC7CCD9)

@Composable
fun AuroraBackground(intensity: Float, modifier: Modifier = Modifier) {
    val reduced = rememberReducedMotion()
    val phases = rememberLoopPhases(auroraBlobs.map { it.periodMs }, reduced, 0f, 1f, RepeatMode.Restart, "aurora")
    val snowPhase = rememberLoopPhases(listOf(60_000), reduced, 0f, 1f, RepeatMode.Restart, "snow")[0]
    val level = intensity.coerceIn(0f, 1f)
    Box(modifier = modifier) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            drawRect(Brush.verticalGradient(listOf(AuroraPalette.BaseTop, AuroraPalette.BaseBottom)))
            val span = size.minDimension.coerceAtLeast(1f)
            auroraBlobs.forEachIndexed { index, blob ->
                val angle = phases[index].value * 2f * PI.toFloat()
                val center = Offset(
                    x = size.width * (blob.anchorX + blob.driftX * cos(angle)),
                    y = size.height * (blob.anchorY + blob.driftY * sin(angle)),
                )
                val radius = span * blob.radius
                val peak = blob.alpha * level
                drawCircle(
                    brush = Brush.radialGradient(
                        0f to blob.color.copy(alpha = peak),
                        0.35f to blob.color.copy(alpha = peak * 0.7f),
                        0.65f to blob.color.copy(alpha = peak * 0.3f),
                        1f to blob.color.copy(alpha = 0f),
                        center = center,
                        radius = radius,
                    ),
                    radius = radius,
                    center = center,
                )
            }
        }
        DiagonalStripes(level = level, modifier = Modifier.fillMaxSize())
        if (!reduced) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val t = snowPhase.value
                snowFlakes.forEach { flake ->
                    val progress = (flake.phase + t * flake.loops) % 1f
                    val sway = sin((t * flake.loops + flake.phase) * 2f * PI.toFloat()) * flake.swayDp.dp.toPx()
                    drawCircle(
                        color = SnowColor.copy(alpha = 0.75f),
                        radius = flake.radiusDp.dp.toPx(),
                        center = Offset(size.width * flake.x + sway, progress * (size.height + 20f) - 10f),
                    )
                }
            }
        }
    }
}

@Composable
private fun DiagonalStripes(level: Float, modifier: Modifier) {
    Box(
        modifier = modifier
            .graphicsLayer()
            .drawWithCache {
                val spacing = 26.dp.toPx()
                val stripe = 9.dp.toPx()
                val diagonal = hypot(size.width, size.height)
                val count = (diagonal * 2f / spacing).toInt() + 2
                val white = Color.White.copy(alpha = 0.22f * level)
                val accents = listOf(SiteSightColors.EmeraldBright, SiteSightColors.Emerald, SiteSightColors.Sky)
                onDrawBehind {
                    rotate(degrees = 45f, pivot = Offset(size.width / 2f, size.height / 2f)) {
                        val startX = size.width / 2f - diagonal
                        val top = size.height / 2f - diagonal
                        for (i in 0 until count) {
                            val x = startX + i * spacing
                            val color = if (i % 5 == 0) accents[(i / 5) % accents.size].copy(alpha = 0.09f * level) else white
                            drawRect(color = color, topLeft = Offset(x, top), size = Size(stripe, diagonal * 2f))
                        }
                    }
                }
            },
    )
}

private data class FloatingIcon(
    val icon: ImageVector,
    val tint: Color,
    val x: Float,
    val y: Float,
    val size: Dp,
    val periodMs: Int,
)

private val floatingIcons = listOf(
    FloatingIcon(Icons.Rounded.AcUnit, SiteSightColors.Emerald, 0.10f, 0.14f, 34.dp, 6_200),
    FloatingIcon(Icons.Rounded.CardGiftcard, SiteSightColors.Sky, 0.82f, 0.10f, 30.dp, 7_400),
    FloatingIcon(Icons.Rounded.Star, SiteSightColors.Violet, 0.86f, 0.70f, 32.dp, 6_800),
    FloatingIcon(Icons.Rounded.Park, SiteSightColors.Sky, 0.08f, 0.82f, 26.dp, 8_000),
    FloatingIcon(Icons.Rounded.Celebration, SiteSightColors.EmeraldBright, 0.52f, 0.93f, 24.dp, 7_000),
)

@Composable
fun FloatingTradeIcons(modifier: Modifier = Modifier) {
    val reduced = rememberReducedMotion()
    val phases = rememberLoopPhases(floatingIcons.map { it.periodMs }, reduced, -1f, 1f, RepeatMode.Reverse, "tradeIcon")
    BoxWithConstraints(modifier = modifier) {
        floatingIcons.forEachIndexed { index, item ->
            val phase = phases[index]
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .offset(x = maxWidth * item.x - item.size, y = maxHeight * item.y - item.size)
                    .graphicsLayer {
                        val shift = phase.value
                        translationY = shift * 14.dp.toPx()
                        rotationZ = shift * 8f
                    }
                    .size(item.size * 2)
                    .shadow(10.dp, RoundedCornerShape(16.dp), ambientColor = item.tint, spotColor = item.tint)
                    .clip(RoundedCornerShape(16.dp))
                    .background(AuroraPalette.Frost)
                    .border(1.dp, AuroraPalette.FrostBorder, RoundedCornerShape(16.dp)),
            ) {
                Icon(item.icon, contentDescription = null, tint = item.tint, modifier = Modifier.size(item.size))
            }
        }
    }
}

fun frostedBorder(): BorderStroke = BorderStroke(1.dp, AuroraPalette.FrostBorder)

@Composable
fun frostedCardColors(): CardColors = CardDefaults.cardColors(containerColor = AuroraPalette.Frost)

fun Modifier.frostedSurface(shape: Shape, accent: Color = SiteSightColors.Violet, elevation: Dp = 6.dp): Modifier =
    this
        .shadow(elevation, shape, ambientColor = accent.copy(alpha = 0.35f), spotColor = accent.copy(alpha = 0.35f))
        .clip(shape)
        .background(AuroraPalette.Frost)
        .border(1.dp, AuroraPalette.FrostBorder, shape)

@Composable
fun Modifier.pressScale(interactionSource: MutableInteractionSource): Modifier {
    val reduced = rememberReducedMotion()
    val pressed by interactionSource.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && !reduced) 0.97f else 1f, tween(120), label = "pressScale")
    return this.graphicsLayer {
        scaleX = scale
        scaleY = scale
    }
}

@Composable
fun FrostedCard(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(20.dp),
    accent: Color = SiteSightColors.Violet,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val clickable = if (onClick != null) {
        Modifier
            .pressScale(interaction)
            .frostedSurface(shape, accent)
            .clickable(interactionSource = interaction, indication = ripple(), onClick = onClick)
    } else {
        Modifier.frostedSurface(shape, accent)
    }
    Column(modifier = modifier.then(clickable), content = content)
}

@Composable
fun GradientButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    shape: Shape = ButtonDefaults.shape,
    gradient: List<Color> = AuroraPalette.PrimaryGradient,
    contentPadding: PaddingValues = ButtonDefaults.ContentPadding,
    content: @Composable RowScope.() -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val brush = Brush.horizontalGradient(if (enabled) gradient else AuroraPalette.DisabledGradient)
    Button(
        onClick = onClick,
        enabled = enabled,
        shape = shape,
        interactionSource = interaction,
        colors = ButtonDefaults.buttonColors(
            containerColor = Color.Transparent,
            contentColor = Color.White,
            disabledContainerColor = Color.Transparent,
            disabledContentColor = Color.White,
        ),
        contentPadding = contentPadding,
        modifier = modifier
            .pressScale(interaction)
            .shadow(if (enabled) 6.dp else 0.dp, shape, ambientColor = gradient.first(), spotColor = gradient.last())
            .background(brush, shape),
        content = content,
    )
}

@Composable
fun SantaSleigh(modifier: Modifier = Modifier) {
    val reduced = rememberReducedMotion()
    val phase = rememberLoopPhases(listOf(16_000), reduced, 0f, 1f, RepeatMode.Restart, "santa")[0]
    BoxWithConstraints(modifier = modifier) {
        val start = maxWidth
        val travel = maxWidth + 240.dp
        Text(
            text = "🦌🦌🛷🎅",
            fontSize = 30.sp,
            maxLines = 1,
            softWrap = false,
            modifier = Modifier
                .offset(x = start - travel * phase.value, y = 52.dp)
                .graphicsLayer { translationY = sin(phase.value * 6f * PI.toFloat()) * 10.dp.toPx() },
        )
    }
}

@Composable
fun SantaGreetingChip(modifier: Modifier = Modifier) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = modifier
            .clip(RoundedCornerShape(50))
            .background(Color.White.copy(alpha = 0.9f))
            .border(1.dp, SiteSightColors.Emerald.copy(alpha = 0.25f), RoundedCornerShape(50))
            .padding(horizontal = 14.dp, vertical = 7.dp),
    ) {
        Text("🎅", fontSize = 14.sp)
        Text(
            "Ho ho ho! Merry Christmas from SiteSight",
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = SiteSightColors.Emerald,
        )
    }
}
