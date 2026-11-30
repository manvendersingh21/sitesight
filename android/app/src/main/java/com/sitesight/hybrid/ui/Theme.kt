package com.sitesight.hybrid.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.LocalFireDepartment
import androidx.compose.material.icons.rounded.Memory
import androidx.compose.material.icons.rounded.WifiOff
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.EscalationDecision
import com.sitesight.hybrid.model.HackathonPreset
import com.sitesight.hybrid.model.HybridResultMeta

object SiteSightColors {
    val Emerald = Color(0xFFBA0814)
    val EmeraldBright = Color(0xFFED0F1E)
    val Sky = Color(0xFF19B15B)
    val Violet = Color(0xFFCB950B)
    val Amber = Color(0xFFF59E0B)
    val Coral = Color(0xFFF43F5E)
    val DeepPine = Color(0xFF201D1D)
    val Cream = Color(0xFFFFFFFF)
    val SageSurface = Color(0xFFF7F4F4)
    val SkySurface = Color(0xFFF4F9F6)
    val VioletSurface = Color(0xFFFFFBF2)
    val AmberSurface = Color(0xFFFFF8EB)
    val CoralSurface = Color(0xFFFFF1F3)
    val CardWhite = Color(0xFFFFFFFF)
    val BorderMuted = Color(0xFFE8E5E5)
    val TextPrimary = Color(0xFF1E1A1A)
    val TextSecondary = Color(0xFF6D6060)

    val OnDeviceBg = Color(0xFFEFE5E5)
    val OnDeviceText = Color(0xFF930610)
    val InCloudBg = Color(0xFFEAF4EE)
    val InCloudText = Color(0xFF0E6434)
    val PendingBg = Color(0xFFFFF3D6)
    val PendingText = Color(0xFF92400E)
    val DangerBg = Color(0xFFFFE4E8)
    val DangerText = Color(0xFFBE123C)
}

private val SiteSightColorScheme = lightColorScheme(
    primary = SiteSightColors.Emerald,
    onPrimary = Color.White,
    primaryContainer = SiteSightColors.OnDeviceBg,
    onPrimaryContainer = SiteSightColors.DeepPine,
    secondary = SiteSightColors.DeepPine,
    onSecondary = Color.White,
    secondaryContainer = SiteSightColors.SageSurface,
    onSecondaryContainer = SiteSightColors.TextPrimary,
    background = SiteSightColors.Cream,
    onBackground = SiteSightColors.TextPrimary,
    surface = SiteSightColors.CardWhite,
    onSurface = SiteSightColors.TextPrimary,
    surfaceVariant = SiteSightColors.SageSurface,
    onSurfaceVariant = SiteSightColors.TextSecondary,
    outline = SiteSightColors.BorderMuted,
)

@Composable
fun SiteSightTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = SiteSightColorScheme,
        content = content,
    )
}

@Composable
fun InferenceSourcePill(
    source: String,
    latencyMs: Long? = null,
    model: String? = null,
    modifier: Modifier = Modifier,
) {
    val isOnDevice = source == HybridResultMeta.SOURCE_ON_DEVICE
    val bg = if (isOnDevice) SiteSightColors.OnDeviceBg else SiteSightColors.InCloudBg
    val fg = if (isOnDevice) SiteSightColors.OnDeviceText else SiteSightColors.InCloudText
    val label = buildString {
        append(if (isOnDevice) "ON_DEVICE" else "IN_CLOUD")
        if (latencyMs != null && latencyMs > 0L) append(" • ${latencyMs}ms")
        if (!model.isNullOrBlank()) append(" • $model")
    }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        modifier = modifier
            .clip(RoundedCornerShape(999.dp))
            .background(bg)
            .border(1.dp, fg.copy(alpha = 0.2f), RoundedCornerShape(999.dp))
            .padding(horizontal = 10.dp, vertical = 4.dp),
    ) {
        Icon(
            imageVector = if (isOnDevice) Icons.Rounded.Memory else Icons.Rounded.Cloud,
            contentDescription = null,
            tint = fg,
            modifier = Modifier.size(14.dp),
        )
        Text(
            text = label,
            color = fg,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HackathonPresetChipsBar(
    presets: List<HackathonPreset> = HackathonPreset.entries,
    selectedPreset: HackathonPreset?,
    escalationDecision: EscalationDecision? = null,
    onSelectPreset: (HackathonPreset) -> Unit,
    onOpenManualEscalator: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Card(
        colors = frostedCardColors(),
        shape = RoundedCornerShape(16.dp),
        modifier = modifier
            .fillMaxWidth()
            .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(16.dp)),
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.AutoAwesome,
                    contentDescription = null,
                    tint = SiteSightColors.Emerald,
                    modifier = Modifier.size(16.dp),
                )
                Text(
                    text = "Sample scenarios",
                    fontWeight = FontWeight.Bold,
                    color = SiteSightColors.DeepPine,
                    fontSize = 13.sp,
                )
            }
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                presets.forEach { preset ->
                    val isSelected = selectedPreset == preset
                    val chipIcon = when (preset) {
                        HackathonPreset.GAS_ODOR_EMERGENCY -> Icons.Rounded.LocalFireDepartment
                        HackathonPreset.DEAD_ZONE_CAPACITOR_SWAP -> Icons.Rounded.WifiOff
                        HackathonPreset.FORTY_PAGE_MANUAL_ESCALATION -> Icons.Rounded.Description
                    }
                    FilterChip(
                        selected = isSelected,
                        onClick = { onSelectPreset(preset) },
                        leadingIcon = {
                            Icon(
                                imageVector = chipIcon,
                                contentDescription = null,
                                modifier = Modifier.size(15.dp),
                            )
                        },
                        label = {
                            Text(
                                text = preset.chipLabel,
                                fontSize = 12.sp,
                                fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                            )
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = SiteSightColors.OnDeviceBg,
                            selectedLabelColor = SiteSightColors.DeepPine,
                            selectedLeadingIconColor = SiteSightColors.Emerald,
                        ),
                    )
                }
            }
            selectedPreset?.let { active ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(SiteSightColors.SageSurface)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = active.subtitle,
                            fontSize = 11.sp,
                            color = SiteSightColors.TextSecondary,
                            fontWeight = FontWeight.Medium,
                        )
                        if (active == HackathonPreset.FORTY_PAGE_MANUAL_ESCALATION && escalationDecision != null) {
                            Text(
                                text = "Manual loaded: ${escalationDecision.charCount} chars > ${escalationDecision.thresholdChars} limit -> ${escalationDecision.mode.label}",
                                fontSize = 11.sp,
                                color = SiteSightColors.InCloudText,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                    if (active == HackathonPreset.FORTY_PAGE_MANUAL_ESCALATION && onOpenManualEscalator != null) {
                        TextButton(onClick = onOpenManualEscalator) {
                            Icon(
                                imageVector = Icons.Rounded.Bolt,
                                contentDescription = null,
                                tint = SiteSightColors.Emerald,
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                text = "Run Escalator",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = SiteSightColors.Emerald,
                            )
                        }
                    }
                }
            }
        }
    }
}
