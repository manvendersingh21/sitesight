package com.sitesight.hybrid.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoFixHigh
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sitesight.hybrid.model.ContractorOnboardingInput
import com.sitesight.hybrid.model.ContractorProfiles
import com.sitesight.hybrid.model.ContractorRatesEdit
import com.sitesight.hybrid.model.CrewMember
import com.sitesight.hybrid.model.RateItem
import com.sitesight.hybrid.model.RateItems
import com.sitesight.hybrid.model.RateUnit
import com.sitesight.hybrid.model.ServiceTrade

private val SIGN_UP_STEPS = listOf("About you", "Your rates")

private class RatesFormState(
    callout: Long,
    hourly: Long,
    range: String,
    rangeIsAuto: Boolean,
    items: List<RateItem>,
) {
    var calloutText by mutableStateOf(RateItems.dollarsInput(callout))
    var hourlyText by mutableStateOf(RateItems.dollarsInput(hourly))
    var rangeText by mutableStateOf(range)
    var rangeEdited by mutableStateOf(!rangeIsAuto)
    var items by mutableStateOf(items)

    val calloutCents: Long? get() = RateItems.parseDollars(calloutText)
    val hourlyCents: Long? get() = RateItems.parseDollars(hourlyText)

    fun autoRange(): String? {
        val callout = calloutCents ?: return null
        val hourly = hourlyCents ?: return null
        return ContractorProfiles.typicalRange(callout, hourly)
    }

    val effectiveRange: String get() = if (rangeEdited) rangeText else autoRange() ?: rangeText

    fun applyAuto() {
        autoRange()?.let { rangeText = it }
        rangeEdited = false
    }

    fun resetTo(trade: ServiceTrade) {
        val defaults = ContractorProfiles.defaultRates(trade)
        calloutText = RateItems.dollarsInput(defaults.calloutCents)
        hourlyText = RateItems.dollarsInput(defaults.hourlyCents)
        rangeEdited = false
        rangeText = ContractorProfiles.typicalRange(defaults.calloutCents, defaults.hourlyCents)
        items = emptyList()
    }

    fun problem(): String? = when {
        calloutCents == null -> "Enter your visit fee in dollars."
        hourlyCents == null -> "Enter your hourly rate in dollars."
        effectiveRange.trim().length > ContractorProfiles.RANGE_MAX -> "Typical job range can be up to ${ContractorProfiles.RANGE_MAX} characters."
        else -> RateItems.validateList(items)
    }
}

@Composable
private fun ErrorNote(message: String?) {
    if (message.isNullOrBlank()) return
    Surface(color = SiteSightColors.DangerBg, shape = RoundedCornerShape(10.dp)) {
        Text(
            text = message,
            color = SiteSightColors.DangerText,
            fontSize = 12.sp,
            modifier = Modifier.padding(10.dp),
        )
    }
}

@Composable
private fun StepIndicator(step: Int) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
            SIGN_UP_STEPS.indices.forEach { index ->
                val active = index <= step
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .height(6.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(
                            if (active) {
                                Brush.horizontalGradient(AuroraPalette.PrimaryGradient)
                            } else {
                                Brush.horizontalGradient(listOf(SiteSightColors.BorderMuted, SiteSightColors.BorderMuted))
                            },
                        ),
                )
            }
        }
        Text(
            text = "Step ${step + 1} of ${SIGN_UP_STEPS.size} · ${SIGN_UP_STEPS[step]}",
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            color = SiteSightColors.Emerald,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SpecialtyChips(
    options: List<String>,
    selected: List<String>,
    onToggle: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            text = "Specialties · ${selected.size}/${ContractorProfiles.SPECIALTIES_MAX}",
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = SiteSightColors.TextPrimary,
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            options.forEach { option ->
                val isOn = selected.any { it.equals(option, ignoreCase = true) }
                FilterChip(
                    selected = isOn,
                    onClick = { onToggle(option) },
                    enabled = isOn || selected.size < ContractorProfiles.SPECIALTIES_MAX,
                    label = { Text(option, fontSize = 12.sp) },
                )
            }
        }
    }
}

@Composable
private fun MoneyField(label: String, value: String, onChange: (String) -> Unit, suffix: String? = null, modifier: Modifier = Modifier) {
    OutlinedTextField(
        value = value,
        onValueChange = { raw -> onChange(raw.filter { it.isDigit() || it == '.' }.take(10)) },
        label = { Text(label) },
        prefix = { Text("$") },
        suffix = if (suffix != null) {
            { Text(suffix) }
        } else {
            null
        },
        singleLine = true,
        isError = RateItems.parseDollars(value) == null,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        modifier = modifier,
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RatesFields(form: RatesFormState, trade: ServiceTrade) {
    var editing by remember { mutableStateOf<RateItem?>(null) }
    var addingCustom by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            MoneyField("Visit fee", form.calloutText, { form.calloutText = it }, modifier = Modifier.weight(1f))
            MoneyField("Hourly", form.hourlyText, { form.hourlyText = it }, suffix = "/hr", modifier = Modifier.weight(1f))
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = form.effectiveRange,
                onValueChange = {
                    form.rangeText = it.take(ContractorProfiles.RANGE_MAX)
                    form.rangeEdited = true
                },
                label = { Text("Typical job") },
                supportingText = { Text(if (form.rangeEdited) "Edited by you" else "Auto from your rates") },
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
            OutlinedButton(
                onClick = form::applyAuto,
                enabled = form.autoRange() != null,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, SiteSightColors.Violet),
            ) {
                Icon(Icons.Rounded.AutoFixHigh, contentDescription = null, tint = SiteSightColors.Violet, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text("Auto", color = SiteSightColors.Violet)
            }
        }

        Text(
            text = "Services & prices · ${form.items.size}/${RateItems.MAX_ITEMS}",
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = SiteSightColors.TextPrimary,
        )
        if (form.items.isEmpty()) {
            Text("Optional. Add the jobs you do most so customers see your prices.", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
        }
        form.items.forEach { item ->
            Surface(
                color = Color.White,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, SiteSightColors.BorderMuted),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.padding(start = 12.dp, top = 2.dp, bottom = 2.dp, end = 2.dp),
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(item.label, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = SiteSightColors.TextPrimary)
                        Text(RateItems.display(item), fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                    }
                    IconButton(onClick = { editing = item }) {
                        Icon(Icons.Rounded.Edit, contentDescription = "Edit ${item.label}", tint = SiteSightColors.Sky)
                    }
                    IconButton(onClick = { form.items = form.items.filterNot { it.id == item.id } }) {
                        Icon(Icons.Rounded.Close, contentDescription = "Remove ${item.label}", tint = SiteSightColors.Coral)
                    }
                }
            }
        }
        if (form.items.size < RateItems.MAX_ITEMS) {
            val unused = RateItems.unusedSuggestions(trade, form.items)
            if (unused.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    unused.forEach { suggestion ->
                        Surface(
                            color = SiteSightColors.SageSurface,
                            shape = RoundedCornerShape(999.dp),
                            onClick = {
                                if (form.items.size < RateItems.MAX_ITEMS) {
                                    form.items = form.items + RateItems.newItem(
                                        label = suggestion.label,
                                        priceCents = suggestion.priceCents,
                                        unit = suggestion.unit,
                                        epochMillis = System.currentTimeMillis(),
                                        index = form.items.size,
                                    )
                                }
                            },
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                            ) {
                                Icon(Icons.Rounded.Add, contentDescription = null, tint = SiteSightColors.Emerald, modifier = Modifier.size(14.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    "${suggestion.label} · ${RateItems.display(suggestion)}",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = SiteSightColors.DeepPine,
                                )
                            }
                        }
                    }
                }
            }
            TextButton(onClick = { addingCustom = true }) {
                Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text("Add a custom service")
            }
        }
    }

    editing?.let { item ->
        RateItemDialog(
            initial = item,
            onDismiss = { editing = null },
            onSave = { saved ->
                form.items = form.items.map { if (it.id == item.id) saved else it }
                editing = null
            },
        )
    }
    if (addingCustom) {
        RateItemDialog(
            initial = null,
            onDismiss = { addingCustom = false },
            onSave = { saved ->
                if (form.items.size < RateItems.MAX_ITEMS) form.items = form.items + saved
                addingCustom = false
            },
            newIndex = form.items.size,
        )
    }
}

@Composable
private fun RateItemDialog(
    initial: RateItem?,
    onDismiss: () -> Unit,
    onSave: (RateItem) -> Unit,
    newIndex: Int = 0,
) {
    var label by remember { mutableStateOf(initial?.label.orEmpty()) }
    var price by remember { mutableStateOf(initial?.let { RateItems.dollarsInput(it.priceCents) }.orEmpty()) }
    var unit by remember { mutableStateOf(initial?.unit ?: RateUnit.FLAT) }
    val cents = RateItems.parseDollars(price)
    val candidate = cents?.let {
        initial?.copy(label = label.trim(), priceCents = it, unit = unit)
            ?: RateItems.newItem(label, it, unit, System.currentTimeMillis(), newIndex)
    }
    val problem = if (cents == null) "Enter a price in dollars." else candidate?.let(RateItems::validate)
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = Color.White,
        title = { Text(if (initial == null) "Add a service" else "Edit service") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = label,
                    onValueChange = { label = it.take(RateItems.LABEL_MAX) },
                    label = { Text("Service") },
                    placeholder = { Text("Garbage disposal install") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                MoneyField("Price", price, { price = it }, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    RateUnit.entries.forEach { option ->
                        FilterChip(
                            selected = unit == option,
                            onClick = { unit = option },
                            label = { Text(option.displayLabel, fontSize = 12.sp) },
                        )
                    }
                }
                candidate?.takeIf { problem == null }?.let {
                    Text("Customers see: ${RateItems.display(it)}", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                }
            }
        },
        confirmButton = {
            TextButton(
                onClick = { candidate?.let(onSave) },
                enabled = problem == null && candidate != null,
            ) { Text("Save", fontWeight = FontWeight.Bold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
fun ContractorOnboardingScreen(
    pending: PendingContractorOnboarding,
    isBusy: Boolean,
    errorMessage: String?,
    onSubmit: (ContractorOnboardingInput) -> Unit,
    onCancel: () -> Unit,
) {
    var step by remember { mutableStateOf(0) }
    var name by remember { mutableStateOf(pending.displayName) }
    var businessName by remember { mutableStateOf("") }
    var trade by remember { mutableStateOf(ServiceTrade.PLUMBING) }
    var address by remember { mutableStateOf("") }
    var yearsText by remember { mutableStateOf("") }
    var license by remember { mutableStateOf("") }
    var bio by remember { mutableStateOf("") }
    var specialties by remember { mutableStateOf(emptyList<String>()) }
    var localError by remember { mutableStateOf<String?>(null) }
    val rates = remember {
        val defaults = ContractorProfiles.defaultRates(ServiceTrade.PLUMBING)
        RatesFormState(
            callout = defaults.calloutCents,
            hourly = defaults.hourlyCents,
            range = ContractorProfiles.typicalRange(defaults.calloutCents, defaults.hourlyCents),
            rangeIsAuto = true,
            items = emptyList(),
        )
    }
    val years = yearsText.toIntOrNull()
    val city = ContractorProfiles.cityFromAddress(address)

    fun aboutProblem(): String? = when {
        name.isBlank() -> "Enter your name."
        businessName.isBlank() -> "Enter your business name."
        address.trim().length < ContractorProfiles.ADDRESS_MIN -> "Enter your business address."
        yearsText.isNotBlank() && (years == null || years !in 0..ContractorProfiles.YEARS_MAX) -> "Years in the trade should be 0 to ${ContractorProfiles.YEARS_MAX}."
        else -> null
    }

    Box(modifier = Modifier.fillMaxSize()) {
        AuroraBackground(intensity = 1f, modifier = Modifier.fillMaxSize())
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .imePadding(),
            contentPadding = PaddingValues(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
        ) {
            item {
                TextButton(
                    onClick = {
                        if (step == 0) {
                            onCancel()
                        } else {
                            localError = null
                            step = 0
                        }
                    },
                ) {
                    Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = if (step == 0) "Cancel" else "Back")
                    Spacer(Modifier.width(4.dp))
                    Text(if (step == 0) "Cancel" else "Back")
                }
            }
            item {
                FrostedCard(
                    shape = RoundedCornerShape(22.dp),
                    accent = if (step == 0) SiteSightColors.Sky else SiteSightColors.Violet,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        StepIndicator(step)
                        Text(
                            text = if (step == 0) "Set up your business" else "What you charge",
                            fontSize = 22.sp,
                            fontWeight = FontWeight.Bold,
                            color = SiteSightColors.TextPrimary,
                        )
                        Text(text = pending.email, fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                        ErrorNote(localError ?: errorMessage)
                        if (step == 0) {
                            OutlinedTextField(
                                value = name,
                                onValueChange = { name = it.take(ContractorProfiles.NAME_MAX) },
                                label = { Text("Your name") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = businessName,
                                onValueChange = { businessName = it.take(ContractorProfiles.BUSINESS_MAX) },
                                label = { Text("Business name") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                ServiceTrade.entries.forEach { option ->
                                    FilterChip(
                                        selected = trade == option,
                                        onClick = {
                                            if (trade != option) {
                                                trade = option
                                                specialties = emptyList()
                                                rates.resetTo(option)
                                            }
                                        },
                                        label = { Text(option.displayLabel) },
                                    )
                                }
                            }
                            OutlinedTextField(
                                value = address,
                                onValueChange = { address = it.take(ContractorProfiles.ADDRESS_MAX) },
                                label = { Text("Business address") },
                                placeholder = { Text("2415 Valencia St, San Francisco, CA") },
                                supportingText = { Text("Customers only see your city.") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                OutlinedTextField(
                                    value = yearsText,
                                    onValueChange = { yearsText = it.filter(Char::isDigit).take(2) },
                                    label = { Text("Years in trade") },
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    modifier = Modifier.weight(1f),
                                )
                                OutlinedTextField(
                                    value = license,
                                    onValueChange = { license = it.take(ContractorProfiles.LICENSE_MAX) },
                                    label = { Text("License #") },
                                    singleLine = true,
                                    modifier = Modifier.weight(1.3f),
                                )
                            }
                            OutlinedTextField(
                                value = bio,
                                onValueChange = { bio = it.take(ContractorProfiles.BIO_MAX) },
                                label = { Text("Short bio for customers") },
                                placeholder = { Text(ContractorProfiles.defaultBio(trade, city)) },
                                supportingText = { Text("${bio.length}/${ContractorProfiles.BIO_MAX}") },
                                minLines = 2,
                                maxLines = 4,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            SpecialtyChips(
                                options = ContractorProfiles.specialtySuggestions(trade),
                                selected = specialties,
                                onToggle = { specialties = ContractorProfiles.toggleSpecialty(specialties, it) },
                            )
                            GradientButton(
                                onClick = {
                                    localError = aboutProblem()
                                    if (localError == null) step = 1
                                },
                                enabled = !isBusy,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Next", fontWeight = FontWeight.Bold)
                                Spacer(Modifier.width(6.dp))
                                Icon(Icons.AutoMirrored.Rounded.ArrowForward, contentDescription = null, modifier = Modifier.size(16.dp))
                            }
                        } else {
                            Text(
                                "Prefilled with typical ${trade.displayLabel.lowercase()} rates. Change anything.",
                                fontSize = 12.sp,
                                color = SiteSightColors.TextSecondary,
                            )
                            RatesFields(form = rates, trade = trade)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                OutlinedButton(
                                    onClick = {
                                        localError = null
                                        step = 0
                                    },
                                    enabled = !isBusy,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(1f),
                                ) { Text("Back") }
                                GradientButton(
                                    onClick = {
                                        localError = aboutProblem() ?: rates.problem()
                                        if (localError == null) {
                                            onSubmit(
                                                ContractorOnboardingInput(
                                                    businessName = businessName,
                                                    trade = trade,
                                                    address = address,
                                                    name = name,
                                                    yearsExperience = years,
                                                    licenseNumber = license,
                                                    bio = bio,
                                                    specialties = specialties,
                                                    calloutCents = rates.calloutCents,
                                                    hourlyCents = rates.hourlyCents,
                                                    typicalRange = rates.effectiveRange,
                                                    rateItems = rates.items,
                                                ),
                                            )
                                        }
                                    },
                                    enabled = !isBusy,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.weight(2f),
                                ) {
                                    Text(if (isBusy) "Saving…" else "Create profile", fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RatesEditorSheet(
    pro: CrewMember,
    saving: Boolean,
    onDismiss: () -> Unit,
    onSave: (ContractorRatesEdit) -> Boolean,
) {
    val autoNow = ContractorProfiles.typicalRange(pro.calloutCents, pro.hourlyCents)
    val form = remember(pro.id) {
        RatesFormState(
            callout = pro.calloutCents,
            hourly = pro.hourlyCents,
            range = pro.typicalRange.ifBlank { autoNow },
            rangeIsAuto = pro.typicalRange.isBlank() || pro.typicalRange == autoNow,
            items = pro.rateItems,
        )
    }
    var bio by remember(pro.id) { mutableStateOf(pro.bio) }
    var specialties by remember(pro.id) { mutableStateOf(pro.specialties) }
    var localError by remember(pro.id) { mutableStateOf<String?>(null) }
    val options = (ContractorProfiles.specialtySuggestions(pro.primaryTrade) + pro.specialties)
        .distinctBy { it.lowercase() }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = Color.White,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .navigationBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Rates & services", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = SiteSightColors.TextPrimary)
            Text("Customers see these on your profile and the Pros list.", fontSize = 12.sp, color = SiteSightColors.TextSecondary)
            ErrorNote(localError)
            RatesFields(form = form, trade = pro.primaryTrade)
            OutlinedTextField(
                value = bio,
                onValueChange = { bio = it.take(ContractorProfiles.BIO_MAX) },
                label = { Text("Short bio") },
                supportingText = { Text("${bio.length}/${ContractorProfiles.BIO_MAX}") },
                minLines = 2,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth(),
            )
            SpecialtyChips(
                options = options,
                selected = specialties,
                onToggle = { specialties = ContractorProfiles.toggleSpecialty(specialties, it) },
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = onDismiss,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f),
                ) { Text("Cancel") }
                GradientButton(
                    onClick = {
                        localError = form.problem()
                        val callout = form.calloutCents
                        val hourly = form.hourlyCents
                        if (localError == null && callout != null && hourly != null) {
                            val edit = ContractorRatesEdit(
                                calloutCents = callout,
                                hourlyCents = hourly,
                                typicalRange = form.effectiveRange,
                                rateItems = form.items,
                                bio = bio,
                                specialties = specialties,
                            )
                            localError = ContractorProfiles.validateRates(edit)
                            if (localError == null && onSave(edit)) onDismiss()
                        }
                    },
                    enabled = !saving,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(2f),
                ) {
                    Text(if (saving) "Saving…" else "Save", fontWeight = FontWeight.Bold)
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}
