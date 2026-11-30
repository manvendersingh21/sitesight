package com.sitesight.hybrid.ui

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.TokenUsage
import com.sitesight.hybrid.model.TokenUsageDay

@Composable
fun AiUsageCard(
    today: TokenUsageDay?,
    yesterday: TokenUsageDay?,
) {
    val float = floatingOffset(amplitude = 2.dp, periodMs = 3000)
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = Color.White,
        border = BorderStroke(1.dp, SiteSightColors.BorderMuted),
        modifier = Modifier.fillMaxWidth().animateContentSize(),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .offset(y = float)
                        .size(34.dp)
                        .background(Brush.linearGradient(listOf(SiteSightColors.VioletSurface, SiteSightColors.SkySurface)), CircleShape),
                ) {
                    Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = SiteSightColors.Violet, modifier = Modifier.size(18.dp))
                }
                Text("AI usage", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                UsageTile(label = "Today", day = today, accent = SiteSightColors.Emerald, surface = SiteSightColors.SageSurface, modifier = Modifier.weight(1f))
                UsageTile(label = "Yesterday", day = yesterday, accent = SiteSightColors.Sky, surface = SiteSightColors.SkySurface, modifier = Modifier.weight(1f))
            }
            if (TokenUsage.showsNoSavingsExplanation(listOf(today, yesterday))) {
                Text(TokenUsage.NO_SAVINGS_TEXT, fontSize = 12.sp, color = SiteSightColors.TextSecondary)
            }
            Text(TokenUsage.VOICE_NOT_INCLUDED, fontSize = 11.sp, color = SiteSightColors.TextSecondary)
        }
    }
}

@Composable
private fun UsageTile(
    label: String,
    day: TokenUsageDay?,
    accent: Color,
    surface: Color,
    modifier: Modifier = Modifier,
) {
    val cloud = (day?.cloudTokens ?: 0L).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
    val shown by animateIntAsState(targetValue = cloud, animationSpec = tween(if (rememberReducedMotion()) 0 else 600), label = "cloudTokens")
    Surface(shape = RoundedCornerShape(16.dp), color = surface, modifier = modifier) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(label.uppercase(), fontSize = 10.sp, fontWeight = FontWeight.Bold, color = accent)
            Text(TokenUsage.formatCount(shown.toLong()), fontSize = 22.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
            Text("cloud tokens used", fontSize = 11.sp, color = SiteSightColors.TextSecondary)
            Text(TokenUsage.savedLine(day), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = SiteSightColors.OnDeviceText)
            Text(TokenUsage.runsLine(day), fontSize = 11.sp, color = SiteSightColors.TextSecondary)
        }
    }
}
