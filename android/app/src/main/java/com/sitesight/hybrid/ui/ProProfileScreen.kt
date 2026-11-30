package com.sitesight.hybrid.ui

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.Chat
import androidx.compose.material.icons.rounded.AcUnit
import androidx.compose.material.icons.rounded.AddAPhoto
import androidx.compose.material.icons.rounded.Build
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.ElectricalServices
import androidx.compose.material.icons.rounded.EvStation
import androidx.compose.material.icons.rounded.LocalFireDepartment
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.PhotoLibrary
import androidx.compose.material.icons.rounded.Plumbing
import androidx.compose.material.icons.rounded.Power
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.SupportAgent
import androidx.compose.material.icons.rounded.Thermostat
import androidx.compose.material.icons.rounded.Verified
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material.icons.rounded.WaterDrop
import androidx.compose.material.icons.rounded.Whatshot
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.sitesight.hybrid.data.ProPhotoCodec
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.ProPhoto
import com.sitesight.hybrid.model.ProPhotos
import com.sitesight.hybrid.model.ProProfiles
import com.sitesight.hybrid.model.RateItems
import com.sitesight.hybrid.model.ServiceTrade
import com.sitesight.hybrid.model.firstNameOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

private const val CAPTURE_DIR = "pro_photos"
private const val GRID_COLUMNS = 3

private fun newCaptureUri(context: Context): Uri? = runCatching {
    val dir = File(context.cacheDir, CAPTURE_DIR).apply { mkdirs() }
    dir.listFiles()?.forEach { it.delete() }
    val file = File(dir, "capture_${System.currentTimeMillis()}.jpg")
    FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
}.getOrNull()

private fun tradeGradient(trade: ServiceTrade): List<Color> = when (trade) {
    ServiceTrade.ELECTRICAL -> listOf(SiteSightColors.Amber, SiteSightColors.Coral)
    ServiceTrade.PLUMBING -> listOf(SiteSightColors.Sky, SiteSightColors.Violet)
    ServiceTrade.HVAC -> listOf(SiteSightColors.EmeraldBright, SiteSightColors.Sky)
}

private fun exampleIcon(trade: ServiceTrade, index: Int): ImageVector = when (trade) {
    ServiceTrade.ELECTRICAL -> listOf(Icons.Rounded.ElectricalServices, Icons.Rounded.Power, Icons.Rounded.EvStation)
    ServiceTrade.PLUMBING -> listOf(Icons.Rounded.WaterDrop, Icons.Rounded.Whatshot, Icons.Rounded.Plumbing)
    ServiceTrade.HVAC -> listOf(Icons.Rounded.AcUnit, Icons.Rounded.LocalFireDepartment, Icons.Rounded.Thermostat)
}.getOrElse(index) { Icons.Rounded.Build }

@Composable
fun ProProfileScreen(
    pro: CrewMember,
    state: SiteSightUiState,
    vm: SiteSightViewModel,
    onDirectCall: (CrewMember) -> Unit,
    onAiCall: (CrewMember) -> Unit,
) {
    BackHandler(onBack = vm::closeProProfile)
    val reduced = rememberReducedMotion()
    val visibility = remember(pro.id) { MutableTransitionState(false).apply { targetState = true } }
    val owner = state.isOwnProfile
    var viewerIndex by remember(pro.id) { mutableStateOf<Int?>(null) }
    var pendingDelete by remember(pro.id) { mutableStateOf<ProPhoto?>(null) }
    var editingRates by remember(pro.id) { mutableStateOf(false) }
    val pickers = rememberPhotoPickers(vm)

    AnimatedVisibility(
        visibleState = visibility,
        enter = if (reduced) fadeIn(tween(0)) else fadeIn(tween(240)) + scaleIn(tween(240), initialScale = 0.96f),
        exit = fadeOut(tween(160)),
        label = "proProfile",
    ) {
        Surface(color = AuroraPalette.BaseTop, modifier = Modifier.fillMaxSize()) {
            Box(modifier = Modifier.fillMaxSize()) {
                AuroraBackground(intensity = 0.35f, modifier = Modifier.fillMaxSize())
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .systemBarsPadding()
                        .imePadding(),
                ) {
                    ProfileTopBar(title = if (owner) "My profile" else "Profile", onBack = vm::closeProProfile)
                    state.bannerMessage?.let { message ->
                        Surface(color = SiteSightColors.SageSurface, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(message, color = SiteSightColors.OnDeviceText, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                TextButton(onClick = vm::dismissBanner) { Text("OK", color = SiteSightColors.OnDeviceText, fontWeight = FontWeight.Bold) }
                            }
                        }
                    }
                    state.errorMessage?.let { message ->
                        Surface(color = SiteSightColors.DangerBg, modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Icon(Icons.Rounded.WarningAmber, contentDescription = null, tint = SiteSightColors.DangerText, modifier = Modifier.size(16.dp))
                                Text(message, color = SiteSightColors.DangerText, fontSize = 12.sp, modifier = Modifier.weight(1f))
                                TextButton(onClick = vm::dismissError) { Text("Dismiss", color = SiteSightColors.DangerText, fontWeight = FontWeight.Bold) }
                            }
                        }
                    }
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 32.dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        item(key = "header") { ProfileHeader(pro) }
                        if (owner) {
                            item(key = "owner") { OwnerPhotoActions(onCamera = pickers.first, onGallery = pickers.second) }
                            item(key = "usage") { AiUsageCard(today = state.tokenUsageToday, yesterday = state.tokenUsageYesterday) }
                            item(key = "ownerRates") { RatesSection(pro, title = "Rates & services", onEdit = { editingRates = true }) }
                        } else {
                            item(key = "actions") {
                                ProfileActions(
                                    pro = pro,
                                    busy = state.activeCustomerCall != null,
                                    onDirectCall = { onDirectCall(pro) },
                                    onAiCall = { onAiCall(pro) },
                                    onMessage = { vm.openThreadWithPro(pro) },
                                )
                            }
                        }
                        item(key = "photos") {
                            WorkPhotosSection(
                                pro = pro,
                                photos = state.proPhotos,
                                thumbs = state.proPhotoThumbs,
                                loading = state.isLoadingProPhotos,
                                owner = owner,
                                onOpen = { index -> viewerIndex = index },
                                onDelete = { photo -> pendingDelete = photo },
                            )
                        }
                        item(key = "about") {
                            ProfileSection("About") {
                                Text(ProProfiles.aboutText(pro), fontSize = 14.sp, color = SiteSightColors.TextPrimary)
                            }
                        }
                        item(key = "specialties") { SpecialtiesSection(pro) }
                        if (!owner) item(key = "rates") { RatesSection(pro, title = "Rates", onEdit = null) }
                    }
                }
            }
        }
    }

    viewerIndex?.let { index ->
        if (state.proPhotos.isNotEmpty()) {
            PhotoViewer(
                photos = state.proPhotos,
                thumbs = state.proPhotoThumbs,
                startIndex = index.coerceIn(0, state.proPhotos.lastIndex),
                onDismiss = { viewerIndex = null },
            )
        }
    }

    pendingDelete?.let { photo ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            containerColor = Color.White,
            title = { Text("Delete this photo?") },
            text = { Text("Customers will no longer see it on your profile.") },
            confirmButton = {
                TextButton(onClick = {
                    pendingDelete = null
                    viewerIndex = null
                    vm.deleteProPhoto(photo)
                }) { Text("Delete", color = SiteSightColors.Coral, fontWeight = FontWeight.Bold) }
            },
            dismissButton = { TextButton(onClick = { pendingDelete = null }) { Text("Keep") } },
        )
    }

    if (owner && editingRates) {
        RatesEditorSheet(
            pro = pro,
            saving = state.isSavingRates,
            onDismiss = { editingRates = false },
            onSave = vm::saveContractorRates,
        )
    }

    state.proPhotoDraft?.let { draft ->
        PhotoDraftDialog(
            draft = draft,
            saving = state.isSavingProPhoto,
            onPost = vm::postProPhoto,
            onCancel = vm::discardProPhotoDraft,
        )
    }
}

@Composable
private fun ProfileTopBar(title: String, onBack: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 4.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) {
            Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Back", tint = SiteSightColors.TextPrimary)
        }
        Text(title, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
    }
}

@Composable
private fun ProfileHeader(pro: CrewMember) {
    val accent = tradeAccent(pro.primaryTrade)
    val company = pro.businessName.ifBlank { pro.roleTitle }.trim()
    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(modifier = Modifier.offset(y = floatingOffset(3.dp, 3200))) {
            InitialsAvatar(pro.name, accent, 84.dp)
        }
        Text(pro.name, fontSize = 22.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
        if (company.isNotEmpty() && company != pro.name) {
            Text(company, fontSize = 14.sp, color = SiteSightColors.TextSecondary)
        }
        StatusPill(pro.primaryTrade.displayLabel, accent.copy(alpha = 0.12f), accent)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            val filled = ProProfiles.filledStars(pro.rating)
            repeat(5) { star ->
                Icon(
                    Icons.Rounded.Star,
                    contentDescription = null,
                    tint = if (star < filled && pro.reviewCount > 0) SiteSightColors.Amber else SiteSightColors.BorderMuted,
                    modifier = Modifier.size(16.dp),
                )
            }
            Spacer(Modifier.width(4.dp))
            Text(ProProfiles.ratingLine(pro), fontSize = 13.sp, color = SiteSightColors.TextSecondary)
        }
        if (pro.licenseNumber.isNotBlank()) {
            HeaderFact(Icons.Rounded.Verified, "License ${pro.licenseNumber}", SiteSightColors.Emerald)
        }
        HeaderFact(Icons.Rounded.LocationOn, ProProfiles.locationLine(pro), SiteSightColors.Sky)
        HeaderFact(Icons.Rounded.Schedule, "Typically arrives in ${pro.etaMinutes} min", SiteSightColors.Violet)
    }
}

@Composable
private fun HeaderFact(icon: ImageVector, text: String, tint: Color) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
        Text(text, fontSize = 13.sp, color = SiteSightColors.TextSecondary)
    }
}

@Composable
private fun ProfileActions(
    pro: CrewMember,
    busy: Boolean,
    onDirectCall: () -> Unit,
    onAiCall: () -> Unit,
    onMessage: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            GradientButton(
                onClick = onDirectCall,
                enabled = !busy,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Rounded.Call, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Call ${firstNameOf(pro.name)}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
            }
            OutlinedButton(
                onClick = onAiCall,
                enabled = !busy,
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, SiteSightColors.Violet),
                modifier = Modifier.weight(1f),
            ) {
                Icon(Icons.Rounded.SupportAgent, contentDescription = null, tint = SiteSightColors.Violet, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text("Call their AI", fontSize = 13.sp, color = SiteSightColors.Violet, maxLines = 1)
            }
        }
        OutlinedButton(
            onClick = onMessage,
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(1.dp, SiteSightColors.Sky),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Icon(Icons.AutoMirrored.Rounded.Chat, contentDescription = null, tint = SiteSightColors.Sky, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text("Message", fontSize = 13.sp, color = SiteSightColors.Sky)
        }
    }
}

@Composable
private fun rememberPhotoPickers(vm: SiteSightViewModel): Pair<() -> Unit, () -> Unit> {
    val context = LocalContext.current
    var pendingCameraUri by rememberSaveable { mutableStateOf<Uri?>(null) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        val uri = pendingCameraUri
        if (saved && uri != null) vm.stageProPhoto(uri)
    }
    val launchCamera: () -> Unit = {
        val uri = newCaptureUri(context)
        if (uri == null) {
            vm.showError("Couldn't open the camera.")
        } else {
            pendingCameraUri = uri
            runCatching { camera.launch(uri) }.onFailure { vm.showError("No camera app is available.") }
        }
    }
    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) launchCamera() else vm.showError("Camera permission is off.")
    }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) vm.stageProPhoto(uri)
    }
    val onCamera: () -> Unit = {
        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        if (granted) launchCamera() else cameraPermission.launch(Manifest.permission.CAMERA)
    }
    val onGallery: () -> Unit = { gallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
    return onCamera to onGallery
}

@Composable
private fun OwnerPhotoActions(onCamera: () -> Unit, onGallery: () -> Unit) {
    Surface(
        color = SiteSightColors.SageSurface,
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Rounded.AddAPhoto, contentDescription = null, tint = SiteSightColors.Emerald)
                Column {
                    Text("Add work photo", fontWeight = FontWeight.Bold, fontSize = 15.sp, color = SiteSightColors.TextPrimary)
                    Text("Customers see these on your profile.", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                GradientButton(
                    onClick = onCamera,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(Icons.Rounded.CameraAlt, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Camera")
                }
                OutlinedButton(
                    onClick = onGallery,
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, SiteSightColors.Emerald),
                    modifier = Modifier.weight(1f),
                ) {
                    Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, tint = SiteSightColors.Emerald, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Gallery", color = SiteSightColors.Emerald)
                }
            }
        }
    }
}

@Composable
private fun ProfileSection(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        SectionLabel(title)
        content()
    }
}

@Composable
private fun WorkPhotosSection(
    pro: CrewMember,
    photos: List<ProPhoto>,
    thumbs: Map<String, Bitmap>,
    loading: Boolean,
    owner: Boolean,
    onOpen: (Int) -> Unit,
    onDelete: (ProPhoto) -> Unit,
) {
    ProfileSection("Work photos") {
        when {
            photos.isEmpty() && loading -> {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CircularProgressIndicator(color = SiteSightColors.Emerald, strokeWidth = 2.dp, modifier = Modifier.size(18.dp))
                    Text("Loading photos…", fontSize = 13.sp, color = SiteSightColors.TextSecondary)
                }
            }
            photos.isEmpty() -> {
                ExampleTiles(pro.primaryTrade)
                Text(
                    if (owner) {
                        "These are examples, not your work. Add real photos so customers can see what you do."
                    } else {
                        "Examples of typical ${pro.primaryTrade.displayLabel} jobs. ${firstNameOf(pro.name)} hasn't posted work photos yet."
                    },
                    fontSize = 12.sp,
                    color = SiteSightColors.TextSecondary,
                )
            }
            else -> {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    photos.chunked(GRID_COLUMNS).forEachIndexed { rowIndex, row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            row.forEachIndexed { columnIndex, photo ->
                                PhotoTile(
                                    photo = photo,
                                    thumb = thumbs[photo.id],
                                    accent = tradeAccent(pro.primaryTrade),
                                    owner = owner,
                                    onOpen = { onOpen(rowIndex * GRID_COLUMNS + columnIndex) },
                                    onDelete = { onDelete(photo) },
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            repeat(GRID_COLUMNS - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PhotoTile(
    photo: ProPhoto,
    thumb: Bitmap?,
    accent: Color,
    owner: Boolean,
    onOpen: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .aspectRatio(1f)
            .clip(RoundedCornerShape(14.dp))
            .background(accent.copy(alpha = 0.10f))
            .clickable(onClick = onOpen),
        contentAlignment = Alignment.Center,
    ) {
        if (thumb != null) {
            Image(
                bitmap = thumb.asImageBitmap(),
                contentDescription = photo.caption.ifBlank { "Work photo" },
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Icon(Icons.Rounded.PhotoLibrary, contentDescription = null, tint = accent)
        }
        if (owner) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(5.dp)
                    .size(28.dp)
                    .background(Color.White, CircleShape)
                    .clickable(onClick = onDelete),
            ) {
                Icon(Icons.Rounded.Delete, contentDescription = "Delete photo", tint = SiteSightColors.Coral, modifier = Modifier.size(16.dp))
            }
        }
    }
}

@Composable
private fun ExampleTiles(trade: ServiceTrade) {
    val colors = tradeGradient(trade)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        ProPhotos.exampleTiles(trade).forEachIndexed { index, label ->
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .background(Brush.linearGradient(colors)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(exampleIcon(trade, index), contentDescription = null, tint = Color.White, modifier = Modifier.size(34.dp))
                    Surface(
                        color = Color.White,
                        shape = RoundedCornerShape(999.dp),
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(6.dp),
                    ) {
                        Text(
                            "Example",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.TextPrimary,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                }
                Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = SiteSightColors.TextPrimary, maxLines = 2)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SpecialtiesSection(pro: CrewMember) {
    val chips = (pro.specialties + pro.certifications).map { it.trim() }.filter { it.isNotEmpty() }.distinct()
    val accent = tradeAccent(pro.primaryTrade)
    ProfileSection("Specialties") {
        if (chips.isEmpty()) {
            Text("${pro.primaryTrade.displayLabel} repairs and installs.", fontSize = 14.sp, color = SiteSightColors.TextPrimary)
        } else {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                chips.forEach { chip -> StatusPill(chip, accent.copy(alpha = 0.12f), accent) }
            }
        }
    }
}

@Composable
private fun RatesSection(pro: CrewMember, title: String, onEdit: (() -> Unit)?) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Box(modifier = Modifier.weight(1f)) { SectionLabel(title) }
            if (onEdit != null) {
                TextButton(onClick = onEdit) {
                    Icon(Icons.Rounded.Edit, contentDescription = null, tint = SiteSightColors.Sky, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("Edit", color = SiteSightColors.Sky, fontWeight = FontWeight.Bold)
                }
            }
        }
        Surface(
            color = Color.White,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, SiteSightColors.BorderMuted),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                RateRow("Visit", RateItems.dollars(pro.calloutCents))
                RateRow("Hourly", "${RateItems.dollars(pro.hourlyCents)}/hr")
                if (pro.typicalRange.isNotBlank()) RateRow("Typical job", pro.typicalRange)
                if (pro.rateItems.isNotEmpty()) {
                    Text(
                        "Services & prices",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = SiteSightColors.TextPrimary,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    pro.rateItems.forEach { item -> RateRow(item.label, RateItems.display(item)) }
                } else if (onEdit != null) {
                    Text("Add services and prices so customers know what to expect.", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                }
            }
        }
    }
}

@Composable
private fun RateRow(label: String, value: String) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 14.sp, color = SiteSightColors.TextSecondary, modifier = Modifier.weight(1f))
        Text(value, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = SiteSightColors.TextPrimary)
    }
}

@Composable
private fun PhotoViewer(
    photos: List<ProPhoto>,
    thumbs: Map<String, Bitmap>,
    startIndex: Int,
    onDismiss: () -> Unit,
) {
    var index by remember { mutableStateOf(startIndex) }
    val current = index.coerceIn(0, photos.lastIndex)
    val photo = photos[current]
    val bitmap by produceState(thumbs[photo.id], photo.id) {
        value = thumbs[photo.id]
        value = withContext(Dispatchers.Default) { ProPhotoCodec.decodeDataUrl(photo.imageData) } ?: value
    }
    var dragTotal by remember { mutableFloatStateOf(0f) }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(color = Color.White, modifier = Modifier.fillMaxSize()) {
            Column(modifier = Modifier.fillMaxSize().systemBarsPadding()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 4.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close", tint = SiteSightColors.TextPrimary)
                    }
                    Text(
                        "${current + 1} of ${photos.size}",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = SiteSightColors.TextSecondary,
                    )
                }
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp)
                        .pointerInput(photos.size) {
                            detectHorizontalDragGestures(
                                onDragStart = { dragTotal = 0f },
                                onDragEnd = {
                                    if (dragTotal < -80f && index < photos.lastIndex) index += 1
                                    if (dragTotal > 80f && index > 0) index -= 1
                                    dragTotal = 0f
                                },
                                onHorizontalDrag = { _, amount -> dragTotal += amount },
                            )
                        },
                ) {
                    val shown = bitmap
                    if (shown != null) {
                        Image(
                            bitmap = shown.asImageBitmap(),
                            contentDescription = photo.caption.ifBlank { "Work photo" },
                            contentScale = ContentScale.Fit,
                            modifier = Modifier
                                .fillMaxSize()
                                .clip(RoundedCornerShape(16.dp)),
                        )
                    } else {
                        CircularProgressIndicator(color = SiteSightColors.Emerald)
                    }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 8.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = { if (index > 0) index -= 1 }, enabled = current > 0) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Previous photo")
                    }
                    Text(
                        photo.caption.ifBlank { "Work photo" },
                        fontSize = 15.sp,
                        color = SiteSightColors.TextPrimary,
                        modifier = Modifier
                            .weight(1f)
                            .padding(horizontal = 8.dp),
                    )
                    IconButton(onClick = { if (index < photos.lastIndex) index += 1 }, enabled = current < photos.lastIndex) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = "Next photo")
                    }
                }
            }
        }
    }
}

@Composable
private fun PhotoDraftDialog(
    draft: Bitmap,
    saving: Boolean,
    onPost: (String) -> Unit,
    onCancel: () -> Unit,
) {
    var caption by rememberSaveable { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = { if (!saving) onCancel() },
        containerColor = Color.White,
        title = { Text("Add work photo") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Image(
                    bitmap = draft.asImageBitmap(),
                    contentDescription = "Selected photo",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 260.dp)
                        .clip(RoundedCornerShape(12.dp)),
                )
                OutlinedTextField(
                    value = caption,
                    onValueChange = { caption = it.take(ProPhotos.MAX_CAPTION_CHARS) },
                    label = { Text("Caption (optional)") },
                    supportingText = { Text("${caption.length}/${ProPhotos.MAX_CAPTION_CHARS}") },
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            GradientButton(
                onClick = { onPost(caption) },
                enabled = !saving,
                shape = RoundedCornerShape(12.dp),
            ) {
                if (saving) {
                    CircularProgressIndicator(color = Color.White, strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Posting…")
                } else {
                    Text("Post photo", fontWeight = FontWeight.Bold)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onCancel, enabled = !saving) { Text("Cancel") }
        },
    )
}
