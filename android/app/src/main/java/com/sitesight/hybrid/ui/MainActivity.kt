package com.sitesight.hybrid.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.automirrored.rounded.ReceiptLong
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.DateRange
import androidx.compose.material.icons.rounded.Event
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.People
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.sitesight.hybrid.alerts.SessionAlerts
import com.sitesight.hybrid.model.CrewMember

class MainActivity : ComponentActivity() {
    private val vm: SiteSightViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(android.graphics.Color.WHITE, android.graphics.Color.WHITE),
        )
        SessionAlerts.ensureChannels(this)
        handleIntent(intent)
        setContent {
            SiteSightTheme {
                SiteSightRoot(vm)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        SessionAlerts.appVisible = true
    }

    override fun onStop() {
        SessionAlerts.appVisible = false
        super.onStop()
    }

    private fun handleIntent(intent: Intent?) {
        val extras = intent ?: return
        vm.handleDeepLink(
            inboxId = extras.getStringExtra(SessionAlerts.EXTRA_INBOX_ID),
            threadId = extras.getStringExtra(SessionAlerts.EXTRA_THREAD_ID),
        )
    }
}

private data class NavEntry(val tab: SiteSightTab, val label: String, val icon: ImageVector, val badge: Int = 0)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SiteSightRoot(vm: SiteSightViewModel) {
    val state by vm.uiState.collectAsState()
    val directCall by vm.directCall.collectAsState()
    val context = LocalContext.current

    val selectedRole = state.selectedRole
    if (selectedRole == null) {
        RoleSelectionScreen(onSelectRole = vm::chooseUserRole)
        return
    }
    val pendingOnboarding = state.pendingOnboarding
    if (!state.hasSession && pendingOnboarding != null) {
        ContractorOnboardingScreen(
            pending = pendingOnboarding,
            isBusy = state.isBusy,
            errorMessage = state.errorMessage,
            onSubmit = vm::completeContractorOnboarding,
            onCancel = vm::cancelContractorOnboarding,
        )
        return
    }
    if (!state.hasSession) {
        SignInScreen(
            role = selectedRole,
            isBusy = state.isBusy,
            errorMessage = state.errorMessage,
            onBack = vm::clearUserRole,
            onGoogleIdToken = vm::signInWithGoogleIdToken,
            onGoogleError = vm::showError,
            onDeveloperLogin = vm::signInDeveloper,
            onJudgeDemo = vm::signInJudgeDemo,
        )
        return
    }

    val isContractor = state.isContractor
    var notificationsAsked by rememberSaveable { mutableStateOf(false) }
    val notificationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(state.hasSession) {
        val needsAsk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        if (state.hasSession && needsAsk && !notificationsAsked) {
            notificationsAsked = true
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    var pendingMicAction by remember { mutableStateOf<((Boolean) -> Unit)?>(null) }
    val micPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingMicAction?.invoke(granted)
        pendingMicAction = null
    }
    val withMic: ((Boolean) -> Unit) -> Unit = { action ->
        if (hasMicPermission(context)) {
            action(true)
        } else {
            pendingMicAction = action
            micPermission.launch(Manifest.permission.RECORD_AUDIO)
        }
    }
    val locationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { result ->
        if (result.values.any { it }) vm.shareCallerLocation() else vm.locationPermissionDenied()
    }

    val startDirect: (CrewMember) -> Unit = { pro ->
        withMic { granted -> if (granted) vm.startDirectCallToPro(pro) else vm.showError("Allow the microphone to call.") }
    }
    val startAi: (CrewMember) -> Unit = { pro -> withMic { granted -> vm.startAiCall(pro, granted) } }

    BackHandler(enabled = state.openThread != null || state.openAlertId != null) {
        if (state.openThread != null) vm.closeThread() else vm.closeAlert()
    }

    val navItems = if (isContractor) {
        listOf(
            NavEntry(SiteSightTab.ALERTS, "Alerts", Icons.Rounded.Notifications, state.unreadAlerts),
            NavEntry(SiteSightTab.CHATS, "Chats", Icons.AutoMirrored.Rounded.Chat, state.threadSummaries.count { it.pending }),
            NavEntry(SiteSightTab.CALENDAR, "Calendar", Icons.Rounded.DateRange),
            NavEntry(SiteSightTab.BILLS, "Bills", Icons.AutoMirrored.Rounded.ReceiptLong),
            NavEntry(SiteSightTab.TECH_HELP, "Tech Help", Icons.Rounded.AutoAwesome),
        )
    } else {
        listOf(
            NavEntry(SiteSightTab.CONTRACTORS, "Pros", Icons.Rounded.People),
            NavEntry(SiteSightTab.CHATS, "Chats", Icons.AutoMirrored.Rounded.Chat, state.inbox.count { !it.read && it.kind == com.sitesight.hybrid.model.InboxKinds.MESSAGE }),
            NavEntry(SiteSightTab.VISITS, "Visits", Icons.Rounded.Event, state.inbox.count { !it.read && it.kind != com.sitesight.hybrid.model.InboxKinds.MESSAGE }),
        )
    }
    val currentTab = navItems.firstOrNull { it.tab == state.selectedTab }?.tab ?: navItems.first().tab
    val tabOrder = navItems.map { it.tab }

    Box(modifier = Modifier.fillMaxSize()) {
        AuroraBackground(intensity = 0.35f, modifier = Modifier.fillMaxSize())
        Scaffold(
            containerColor = Color.Transparent,
            topBar = {
                Column {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(
                            containerColor = AuroraPalette.FrostBar,
                            scrolledContainerColor = AuroraPalette.FrostBar,
                            titleContentColor = SiteSightColors.TextPrimary,
                        ),
                        navigationIcon = {
                            val me = state.activePro
                            if (isContractor && me != null) {
                                IconButton(onClick = vm::openMyProfile) {
                                    InitialsAvatar(me.name, tradeAccent(me.primaryTrade), 34.dp)
                                }
                            }
                        },
                        title = {
                            Column(modifier = Modifier.clickable(enabled = isContractor && state.activePro != null, onClick = vm::openMyProfile)) {
                                Text(
                                    text = if (isContractor) state.activePro?.name ?: "SiteSight Pro" else "SiteSight",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 18.sp,
                                )
                                Text(
                                    text = if (isContractor) state.activePro?.let { it.businessName.ifBlank { it.primaryTrade.displayLabel } }.orEmpty() else state.signedInDisplayName,
                                    fontSize = 11.sp,
                                    color = SiteSightColors.TextSecondary,
                                )
                            }
                        },
                        actions = {
                            IconButton(onClick = vm::clearUserRole) {
                                Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = "Sign out", tint = SiteSightColors.TextSecondary)
                            }
                        },
                    )
                    if (state.isBusy) {
                        LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth(),
                            color = SiteSightColors.EmeraldBright,
                            trackColor = SiteSightColors.SageSurface,
                        )
                    }
                    AnimatedVisibility(visible = state.errorMessage != null) {
                        MessageStrip(
                            text = state.errorMessage.orEmpty(),
                            background = SiteSightColors.DangerBg,
                            foreground = SiteSightColors.DangerText,
                            icon = Icons.Rounded.WarningAmber,
                            action = "Dismiss",
                            onAction = vm::dismissError,
                        )
                    }
                    AnimatedVisibility(visible = state.bannerMessage != null) {
                        MessageStrip(
                            text = state.bannerMessage.orEmpty(),
                            background = SiteSightColors.SageSurface,
                            foreground = SiteSightColors.OnDeviceText,
                            icon = null,
                            action = "OK",
                            onAction = vm::dismissBanner,
                        )
                    }
                }
            },
            bottomBar = {
                NavigationBar(containerColor = AuroraPalette.FrostBar, tonalElevation = 0.dp) {
                    navItems.forEach { entry ->
                        NavigationBarItem(
                            selected = currentTab == entry.tab,
                            onClick = { vm.selectTab(entry.tab) },
                            icon = {
                                BadgedBox(badge = { if (entry.badge > 0) Badge(containerColor = SiteSightColors.Coral) { Text(entry.badge.toString()) } }) {
                                    Icon(entry.icon, contentDescription = entry.label)
                                }
                            },
                            label = { Text(entry.label, fontSize = 11.sp, maxLines = 1) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = SiteSightColors.Emerald,
                                selectedTextColor = SiteSightColors.Emerald,
                                indicatorColor = SiteSightColors.SageSurface,
                            ),
                        )
                    }
                }
            },
        ) { innerPadding ->
            val reduced = rememberReducedMotion()
            AnimatedContent(
                targetState = currentTab,
                transitionSpec = {
                    if (reduced) {
                        fadeIn(tween(0)) togetherWith fadeOut(tween(0))
                    } else {
                        val forward = tabOrder.indexOf(targetState) >= tabOrder.indexOf(initialState)
                        (slideInHorizontally(tween(260)) { width -> if (forward) width / 5 else -width / 5 } + fadeIn(tween(260))) togetherWith
                            (slideOutHorizontally(tween(200)) { width -> if (forward) -width / 5 else width / 5 } + fadeOut(tween(200)))
                    }
                },
                label = "tabs",
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
            ) { tab ->
                Box(modifier = Modifier.fillMaxSize()) {
                    when (tab) {
                        SiteSightTab.CONTRACTORS -> CustomerContractorsScreen(state = state, vm = vm, onDirectCall = startDirect, onAiCall = startAi)
                        SiteSightTab.ALERTS -> AlertsScreen(state = state, vm = vm)
                        SiteSightTab.CHATS -> ChatsScreen(
                            state = state,
                            vm = vm,
                            onCall = { ref -> withMic { granted -> if (granted) vm.startDirectCallInThread(ref) else vm.showError("Allow the microphone to call.") } },
                        )
                        SiteSightTab.CALENDAR -> ContractorCalendarScreen(state = state, vm = vm)
                        SiteSightTab.BILLS -> BillsScreen(state = state, vm = vm)
                        SiteSightTab.TECH_HELP -> TechHelpScreen(state = state, vm = vm)
                        SiteSightTab.VISITS -> VisitsScreen(state = state, vm = vm)
                        SiteSightTab.FIELD_TECH -> FieldTechScreen(state = state, vm = vm)
                        SiteSightTab.HOMEOWNER_TRIAGE -> HomeownerTriageScreen(state = state, vm = vm)
                        SiteSightTab.QUOTES_STOCK -> QuotesStockScreen(state = state, vm = vm)
                        SiteSightTab.HYBRID_BENCHMARK -> HybridBenchmarkScreen(state = state, vm = vm)
                    }
                }
            }
        }
    }

    state.profilePro?.let { pro ->
        ProProfileScreen(pro = pro, state = state, vm = vm, onDirectCall = startDirect, onAiCall = startAi)
    }

    state.billDraft?.let { draft -> BillEditorDialog(draft = draft, state = state, vm = vm) }

    state.activeCustomerCall?.let { call ->
        AiCallScreen(
            call = call,
            phase = state.aiCallPhase,
            transcript = state.callTranscript,
            notice = state.callNotice,
            muted = state.callMuted,
            locating = state.isLocating,
            onSend = vm::sendInAppCallTurn,
            onToggleMute = {
                if (state.callMuted && !hasMicPermission(context)) {
                    pendingMicAction = vm::onMicPermissionResult
                    micPermission.launch(Manifest.permission.RECORD_AUDIO)
                } else {
                    vm.toggleCallMute()
                }
            },
            onLocation = {
                locationPermission.launch(
                    arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
                )
            },
            onEnd = vm::endInAppCall,
        )
    }

    directCall?.let { ui ->
        DirectCallScreen(
            ui = ui,
            canUseAiReceptionist = !isContractor,
            onAnswer = { withMic { granted -> if (granted) vm.answerDirectCall() else vm.declineDirectCall() } },
            onDecline = vm::declineDirectCall,
            onHangUp = vm::hangUpDirectCall,
            onToggleMute = vm::toggleDirectMute,
            onDismiss = vm::dismissDirectCall,
            onAiReceptionist = { withMic { granted -> vm.switchToAiReceptionist(granted) } },
        )
    }
}

@Composable
private fun MessageStrip(
    text: String,
    background: Color,
    foreground: Color,
    icon: ImageVector?,
    action: String,
    onAction: () -> Unit,
) {
    Surface(color = background, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (icon != null) Icon(icon, contentDescription = null, tint = foreground, modifier = Modifier.size(16.dp))
            Text(text, color = foreground, fontSize = 12.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            TextButton(onClick = onAction) { Text(action, color = foreground, fontWeight = FontWeight.Bold) }
        }
    }
}
