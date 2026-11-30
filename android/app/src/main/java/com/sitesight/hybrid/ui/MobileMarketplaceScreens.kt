package com.sitesight.hybrid.ui

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.ripple
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.foundation.layout.offset
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.rounded.SupportAgent
import androidx.compose.material.icons.rounded.AccountCircle
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.Engineering
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.launch
import com.sitesight.hybrid.model.AppUserRole
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.DevAccounts
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.RateItems

@Composable
fun RoleSelectionScreen(
    onSelectRole: (AppUserRole) -> Unit,
) {
    val reduced = rememberReducedMotion()
    Box(modifier = Modifier.fillMaxSize()) {
        AuroraBackground(intensity = 1f, modifier = Modifier.fillMaxSize())
        HouseArt(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .aspectRatio(HOUSE_ASPECT)
                .offset(y = 28.dp)
                .alpha(0.92f),
        )
        FloatingTradeIcons(modifier = Modifier.fillMaxSize())
        SantaSleigh(modifier = Modifier.fillMaxSize())
        BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .heightIn(min = maxHeight)
                    .systemBarsPadding()
                    .padding(horizontal = 22.dp, vertical = 24.dp),
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(18.dp),
                    modifier = Modifier.widthIn(max = 460.dp).fillMaxWidth(),
                ) {
                    Staggered(0, reduced) { WelcomeBrand() }
                    Staggered(0, reduced) { SantaGreetingChip() }
                    Staggered(1, reduced) { WelcomeHeadline() }
                    Staggered(2, reduced) {
                        Text(
                            text = "Call a pro or their AI receptionist. Chat, book, done.",
                            color = SiteSightColors.TextSecondary,
                            fontSize = 15.sp,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(Color.White.copy(alpha = 0.6f))
                                .padding(horizontal = 14.dp, vertical = 6.dp),
                        )
                    }
                    Spacer(Modifier.height(2.dp))
                    Staggered(3, reduced) {
                        CustomerRoleCard(onClick = { onSelectRole(AppUserRole.CUSTOMER) })
                    }
                    Staggered(4, reduced) {
                        ContractorRoleCard(onClick = { onSelectRole(AppUserRole.CONTRACTOR) })
                    }
                    Staggered(5, reduced) {
                        Text(
                            text = "San Francisco · Plumbing · HVAC · Electrical",
                            color = SiteSightColors.TextSecondary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .clip(RoundedCornerShape(50))
                                .background(Color.White.copy(alpha = 0.85f))
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Staggered(
    index: Int,
    reduced: Boolean,
    content: @Composable () -> Unit,
) {
    val state = remember { MutableTransitionState(false).apply { targetState = true } }
    AnimatedVisibility(
        visibleState = state,
        enter = if (reduced) {
            fadeIn(tween(0))
        } else {
            fadeIn(tween(460, delayMillis = 90 * index)) +
                slideInVertically(tween(520, delayMillis = 90 * index)) { height -> height / 3 }
        },
        label = "welcome$index",
    ) {
        content()
    }
}

@Composable
private fun WelcomeBrand() {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .offset(y = floatingOffset(amplitude = 3.dp))
                .shadow(10.dp, RoundedCornerShape(14.dp), ambientColor = SiteSightColors.Sky, spotColor = SiteSightColors.Violet)
                .size(46.dp)
                .background(Brush.linearGradient(AuroraPalette.HeadlineGradient), RoundedCornerShape(14.dp)),
        ) {
            Icon(Icons.Rounded.Engineering, contentDescription = null, tint = Color.White, modifier = Modifier.size(26.dp))
        }
        Text(
            text = "SiteSight",
            color = SiteSightColors.TextPrimary,
            fontSize = 24.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = (-0.3).sp,
        )
    }
}

@Composable
private fun WelcomeHeadline() {
    val headline = remember {
        buildAnnotatedString {
            append("Plumbers, HVAC & electricians ")
            withStyle(SpanStyle(brush = Brush.linearGradient(AuroraPalette.HeadlineGradient))) {
                append("near you.")
            }
        }
    }
    Text(
        text = headline,
        color = SiteSightColors.TextPrimary,
        fontSize = 34.sp,
        lineHeight = 40.sp,
        fontWeight = FontWeight.ExtraBold,
        letterSpacing = (-0.8).sp,
        textAlign = TextAlign.Center,
    )
}

@Composable
private fun CustomerRoleCard(onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val shape = RoundedCornerShape(22.dp)
    Row(
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .pressScale(interaction)
            .shadow(14.dp, shape, ambientColor = SiteSightColors.EmeraldBright, spotColor = SiteSightColors.Sky)
            .clip(shape)
            .background(Brush.linearGradient(listOf(Color(0xFFBA0814), Color(0xFFD61F2B), Color(0xFF9D0B1C))))
            .border(1.dp, Color.White.copy(alpha = 0.35f), shape)
            .clickable(interactionSource = interaction, indication = ripple(color = Color.White), onClick = onClick)
            .padding(18.dp),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier
                .size(50.dp)
                .background(Color.White.copy(alpha = 0.22f), RoundedCornerShape(15.dp)),
        ) {
            Icon(Icons.Rounded.Search, contentDescription = null, tint = Color.White, modifier = Modifier.size(26.dp))
        }
        Column(verticalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.weight(1f)) {
            Text("CUSTOMER", color = Color.White.copy(alpha = 0.85f), fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
            Text("I need a contractor", color = Color.White, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
            Text("Find a pro and call in the app.", color = Color.White.copy(alpha = 0.92f), fontSize = 13.sp)
        }
        Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = null, tint = Color.White)
    }
}

@Composable
private fun ContractorRoleCard(onClick: () -> Unit) {
    FrostedCard(
        shape = RoundedCornerShape(22.dp),
        accent = SiteSightColors.Violet,
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(18.dp),
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(50.dp)
                    .background(Brush.linearGradient(AuroraPalette.VioletGradient), RoundedCornerShape(15.dp)),
            ) {
                Icon(Icons.Rounded.Engineering, contentDescription = null, tint = Color.White, modifier = Modifier.size(26.dp))
            }
            Column(verticalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.weight(1f)) {
                Text("CONTRACTOR", color = SiteSightColors.Violet, fontSize = 10.sp, fontWeight = FontWeight.Bold, letterSpacing = 0.8.sp)
                Text("I am a contractor", color = SiteSightColors.TextPrimary, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold)
                Text("Your AI answers. You get the jobs.", color = SiteSightColors.TextSecondary, fontSize = 13.sp)
            }
            Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = null, tint = SiteSightColors.Violet)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SignInScreen(
    role: AppUserRole,
    isBusy: Boolean,
    errorMessage: String?,
    onBack: () -> Unit,
    onGoogleIdToken: (String) -> Unit,
    onGoogleError: (String) -> Unit,
    onDeveloperLogin: (handle: String, pin: String) -> Unit,
    onJudgeDemo: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val webClientId = remember(context) { GoogleSignInSupport.webClientId(context) }
    var handleInput by remember { mutableStateOf("") }
    var pinInput by remember { mutableStateOf("") }
    var requestingGoogle by remember { mutableStateOf(false) }
    val busy = isBusy || requestingGoogle

    Box(modifier = Modifier.fillMaxSize()) {
        AuroraBackground(intensity = 1f, modifier = Modifier.fillMaxSize())
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding(),
            contentPadding = PaddingValues(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
        ) {
            item {
                TextButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back")
                    Spacer(Modifier.width(4.dp))
                    Text("Back")
                }
            }

            item {
                FrostedCard(
                    shape = RoundedCornerShape(22.dp),
                    accent = SiteSightColors.Sky,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(
                            text = if (role == AppUserRole.CONTRACTOR) "Contractor sign in" else "Sign in",
                            fontSize = 22.sp,
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.TextPrimary,
                        )

                        if (!errorMessage.isNullOrBlank()) {
                            Surface(color = SiteSightColors.DangerBg, shape = RoundedCornerShape(10.dp)) {
                                Text(
                                    text = errorMessage,
                                    color = SiteSightColors.DangerText,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(10.dp),
                                )
                            }
                        }

                        GradientButton(
                            onClick = onJudgeDemo,
                            enabled = !busy,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = if (role == AppUserRole.CONTRACTOR) "1-Click Judge Demo (Contractor)" else "1-Click Judge Demo (Customer)",
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(vertical = 6.dp),
                            )
                        }
                        Text(
                            text = if (role == AppUserRole.CONTRACTOR) {
                                "Signs in as test plumber Leo Gallagher. No personal Google account needed."
                            } else {
                                "Signs in with Firebase Anonymous Auth as a demo homeowner. No personal Google account needed."
                            },
                            fontSize = 12.sp,
                            color = SiteSightColors.TextSecondary,
                        )

                        GradientButton(
                            onClick = {
                                val clientId = webClientId ?: return@GradientButton
                                requestingGoogle = true
                                scope.launch {
                                    val result = GoogleSignInSupport.requestIdToken(context, clientId)
                                    requestingGoogle = false
                                    when (result) {
                                        is GoogleIdTokenResult.Token -> onGoogleIdToken(result.idToken)
                                        is GoogleIdTokenResult.Failed -> onGoogleError(result.message)
                                        GoogleIdTokenResult.Cancelled -> Unit
                                    }
                                }
                            },
                            enabled = !busy && webClientId != null,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Icon(Icons.Rounded.AccountCircle, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = if (busy) "Signing in…" else "Continue with Google",
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(vertical = 6.dp),
                            )
                        }

                        if (webClientId == null) {
                            Text(
                                text = GoogleSignInSupport.NOT_ENABLED_MESSAGE,
                                fontSize = 12.sp,
                                color = SiteSightColors.TextSecondary,
                            )
                        }
                    }
                }
            }

            if (role == AppUserRole.CONTRACTOR) {
                item {
                    FrostedCard(
                        shape = RoundedCornerShape(22.dp),
                        accent = SiteSightColors.Violet,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text(
                                text = "Developer login",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.Bold,
                                color = SiteSightColors.TextPrimary,
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedTextField(
                                    value = handleInput,
                                    onValueChange = { handleInput = it },
                                    label = { Text("Handle") },
                                    placeholder = { Text("leo") },
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                                    modifier = Modifier.weight(1.4f),
                                )
                                OutlinedTextField(
                                    value = pinInput,
                                    onValueChange = { pinInput = it.filter(Char::isDigit).take(4) },
                                    label = { Text("PIN") },
                                    singleLine = true,
                                    visualTransformation = PasswordVisualTransformation(),
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            Button(
                                onClick = { onDeveloperLogin(handleInput, pinInput) },
                                enabled = !busy && handleInput.isNotBlank() && pinInput.isNotBlank(),
                                colors = ButtonDefaults.buttonColors(containerColor = SiteSightColors.DeepPine),
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Sign in", fontWeight = FontWeight.Bold)
                            }
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                DevAccounts.contractors.forEach { account ->
                                    Surface(
                                        color = SiteSightColors.SageSurface,
                                        shape = RoundedCornerShape(999.dp),
                                        modifier = Modifier.clickable(enabled = !busy) {
                                            handleInput = account.handle
                                            pinInput = DevAccounts.PIN
                                            onDeveloperLogin(account.handle, DevAccounts.PIN)
                                        },
                                    ) {
                                        Text(
                                            text = "${account.handle} · ${account.serviceTrade.displayLabel}",
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = SiteSightColors.DeepPine,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                        )
                                    }
                                }
                            }
                            Text(
                                text = "PIN ${DevAccounts.PIN} · tap a handle to sign in",
                                fontSize = 11.sp,
                                color = SiteSightColors.TextSecondary,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun CustomerContractorsScreen(
    state: SiteSightUiState,
    vm: SiteSightViewModel,
    onDirectCall: (CrewMember) -> Unit,
    onAiCall: (CrewMember) -> Unit,
) {
    var search by remember { mutableStateOf("") }
    val filtered = state.crewMembers.filter { pro ->
        val matchesTrade = state.selectedTradeFilter == null || pro.primaryTrade == state.selectedTradeFilter
        val q = search.trim().lowercase()
        val matchesQuery = q.isEmpty() ||
            pro.name.lowercase().contains(q) ||
            pro.businessName.lowercase().contains(q) ||
            pro.city.lowercase().contains(q) ||
            pro.specialties.any { it.lowercase().contains(q) }
        matchesTrade && matchesQuery
    }.sortedBy { it.etaMinutes }
    val busy = state.activeCustomerCall != null

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    placeholder = { Text("Search pros") },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Color.White,
                        unfocusedContainerColor = AuroraPalette.Frost,
                        unfocusedBorderColor = AuroraPalette.FrostBorder,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    FilterChip(
                        selected = state.selectedTradeFilter == null,
                        onClick = { vm.setTradeFilter(null) },
                        label = { Text("All") },
                    )
                    ServiceTrade.entries.forEach { trade ->
                        FilterChip(
                            selected = state.selectedTradeFilter == trade,
                            onClick = { vm.setTradeFilter(trade) },
                            label = {
                                Text(
                                    when (trade) {
                                        ServiceTrade.PLUMBING -> "Plumbers"
                                        ServiceTrade.HVAC -> "HVAC"
                                        ServiceTrade.ELECTRICAL -> "Electricians"
                                    },
                                )
                            },
                        )
                    }
                }
            }
        }

        items(filtered, key = { it.id }) { pro ->
            val accent = tradeAccent(pro.primaryTrade)
            val company = pro.businessName.ifBlank { pro.roleTitle }
            Card(
                shape = RoundedCornerShape(20.dp),
                colors = frostedCardColors(),
                border = frostedBorder(),
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(20.dp))
                    .clickable(onClickLabel = "Open profile") { vm.openProProfile(pro) },
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        InitialsAvatar(pro.name, accent, 48.dp)
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(pro.name, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
                            Text(
                                listOf(company, pro.primaryTrade.displayLabel).filter { it.isNotBlank() }.joinToString(" · "),
                                fontSize = 12.sp,
                                color = SiteSightColors.TextSecondary,
                                maxLines = 1,
                            )
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                Icon(Icons.Rounded.Star, contentDescription = null, tint = SiteSightColors.Amber, modifier = Modifier.size(14.dp))
                                Text("${pro.rating} · ${RateItems.dollars(pro.calloutCents)} visit", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                            }
                        }
                        StatusPill("${pro.etaMinutes}m", accent.copy(alpha = 0.12f), accent)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        GradientButton(
                            onClick = { onDirectCall(pro) },
                            enabled = !busy,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.weight(1f),
                        ) {
                            Icon(Icons.Rounded.Call, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Call ${pro.name.substringBefore(" ")}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                        }
                        OutlinedButton(
                            onClick = { onAiCall(pro) },
                            enabled = !busy,
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.dp, SiteSightColors.Violet),
                            modifier = Modifier.weight(1f),
                        ) {
                            Icon(Icons.Rounded.SupportAgent, contentDescription = null, tint = SiteSightColors.Violet, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("AI receptionist", fontSize = 13.sp, color = SiteSightColors.Violet, maxLines = 1)
                        }
                        IconButton(onClick = { vm.openThreadWithPro(pro) }) {
                            Icon(Icons.AutoMirrored.Rounded.Chat, contentDescription = "Chat", tint = SiteSightColors.Sky)
                        }
                    }
                }
            }
        }
    }
}

fun tradeAccent(trade: ServiceTrade): Color = when (trade) {
    ServiceTrade.ELECTRICAL -> SiteSightColors.Amber
    ServiceTrade.PLUMBING -> SiteSightColors.Sky
    ServiceTrade.HVAC -> SiteSightColors.Emerald
}

fun hasMicPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
