package com.sitesight.hybrid.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Engineering
import androidx.compose.material.icons.rounded.Remove
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.ai.HybridAiService
import com.sitesight.hybrid.model.UrgencyLevel
import com.sitesight.hybrid.model.formatCentsUsd

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QuotesStockScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            text = "Customer Quotes (${state.quotes.items.size})",
            fontWeight = FontWeight.Bold,
            color = SiteSightColors.DeepPine,
            fontSize = 16.sp,
        )

        if (state.quotes.items.isEmpty()) {
            Card(
                colors = CardDefaults.cardColors(containerColor = SiteSightColors.SageSurface),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = "No quotes yet.",
                    modifier = Modifier.padding(14.dp),
                    color = SiteSightColors.TextSecondary,
                    fontSize = 13.sp,
                )
            }
        } else {
            state.quotes.items.forEach { quote ->
                val tiers = HybridAiService.buildQuoteTiers(quote)
                val activeTierLevel = state.selectedQuoteTiers[quote.id] ?: quote.selectedTier
                val activeTier = tiers.firstOrNull { it.tier == activeTierLevel } ?: tiers[1]
                val totalFormatted = formatCentsUsd(activeTier.totalCents)
                val isApproved = quote.status.equals("approved", ignoreCase = true)
                val rankedCrew = HybridAiService.rankCrewMembers(
                    crew = state.crewMembers,
                    requiredTrade = quote.serviceType,
                    urgency = UrgencyLevel.URGENT,
                    requiredSkus = quote.parts.map { it.sku },
                )
                val topCrew = rankedCrew.firstOrNull()

                Card(
                    colors = frostedCardColors(),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(14.dp)),
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${quote.customerName} • ${quote.serviceType.displayLabel}",
                                fontWeight = FontWeight.Bold,
                                color = SiteSightColors.DeepPine,
                                fontSize = 14.sp,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                text = totalFormatted,
                                fontWeight = FontWeight.ExtraBold,
                                color = SiteSightColors.Emerald,
                                fontSize = 16.sp,
                            )
                        }

                        Text(quote.description, fontSize = 13.sp, color = SiteSightColors.TextPrimary)

                        if (topCrew != null) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(SiteSightColors.OnDeviceBg)
                                    .border(1.dp, SiteSightColors.Emerald.copy(alpha = 0.22f), RoundedCornerShape(10.dp))
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Engineering,
                                        contentDescription = "Recommended crew",
                                        tint = SiteSightColors.Emerald,
                                        modifier = Modifier.size(15.dp),
                                    )
                                    Text(
                                        text = "${topCrew.badgeLabel} • Score ${topCrew.score}",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = SiteSightColors.DeepPine,
                                    )
                                }
                                Text(
                                    text = topCrew.rationale,
                                    fontSize = 11.sp,
                                    color = SiteSightColors.OnDeviceText,
                                )
                            }
                        }

                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            tiers.forEach { option ->
                                val isSelected = option.tier == activeTier.tier
                                FilterChip(
                                    selected = isSelected,
                                    onClick = { vm.selectQuoteTier(quote.id, option.tier) },
                                    leadingIcon = if (option.recommended) {
                                        {
                                            Icon(
                                                imageVector = Icons.Rounded.Star,
                                                contentDescription = null,
                                                modifier = Modifier.size(14.dp),
                                            )
                                        }
                                    } else {
                                        null
                                    },
                                    label = {
                                        Text(
                                            text = "${option.tier.displayLabel} • ${formatCentsUsd(option.totalCents)}",
                                            fontSize = 12.sp,
                                            fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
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

                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(SiteSightColors.SageSurface)
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(3.dp),
                        ) {
                            Text(
                                text = "${activeTier.title} (${activeTier.badge})",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = SiteSightColors.DeepPine,
                            )
                            Text(
                                text = "Labor ${formatCentsUsd(activeTier.laborCents)} • Parts ${formatCentsUsd(activeTier.partsCents)} • ${activeTier.warrantyLabel}",
                                fontSize = 11.sp,
                                color = SiteSightColors.TextSecondary,
                            )
                            Text(
                                text = activeTier.summary,
                                fontSize = 11.sp,
                                color = SiteSightColors.TextPrimary,
                            )
                        }

                        Text(
                            text = "Status: ${quote.status.uppercase()} • Active Tier: ${activeTier.tier.displayLabel} • Source: ${quote.estimateSource}",
                            fontSize = 11.sp,
                            color = SiteSightColors.TextSecondary,
                        )

                        if (!isApproved) {
                            GradientButton(
                                onClick = {
                                    vm.approveQuote(
                                        quoteId = quote.id,
                                        tier = activeTier.tier,
                                        totalCents = activeTier.totalCents,
                                        recommendedCrewId = topCrew?.member?.id,
                                    )
                                },
                            ) {
                                Icon(Icons.Rounded.CheckCircle, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.size(6.dp))
                                Text("Approve ${activeTier.tier.displayLabel} (${totalFormatted})")
                            }
                        }
                    }
                }
            }
        }

        Text(
            text = "Truck Stock Inventory (${state.inventory.items.size})",
            fontWeight = FontWeight.Bold,
            color = SiteSightColors.DeepPine,
            fontSize = 16.sp,
        )

        state.inventory.items.forEach { item ->
            Card(
                colors = frostedCardColors(),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, SiteSightColors.BorderMuted, RoundedCornerShape(14.dp)),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = item.name,
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.DeepPine,
                            fontSize = 14.sp,
                        )
                        Text(
                            text = "${item.sku} • ${item.serviceType.displayLabel}",
                            fontSize = 12.sp,
                            color = SiteSightColors.TextSecondary,
                        )
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(SiteSightColors.SageSurface)
                            .padding(horizontal = 4.dp),
                    ) {
                        IconButton(
                            onClick = { vm.adjustInventory(item, -1) },
                            modifier = Modifier.size(32.dp),
                        ) {
                            Icon(Icons.Rounded.Remove, contentDescription = "Decrease stock")
                        }
                        Text(
                            text = "${item.quantity}",
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.DeepPine,
                            fontSize = 14.sp,
                            modifier = Modifier.padding(horizontal = 6.dp),
                        )
                        IconButton(
                            onClick = { vm.adjustInventory(item, 1) },
                            modifier = Modifier.size(32.dp),
                        ) {
                            Icon(Icons.Rounded.Add, contentDescription = "Increase stock")
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(72.dp))
    }
}
