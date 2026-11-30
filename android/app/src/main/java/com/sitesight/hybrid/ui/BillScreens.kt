package com.sitesight.hybrid.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Inventory2
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.Save
import androidx.compose.material3.AlertDialog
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.sitesight.hybrid.model.BillLineItem
import com.sitesight.hybrid.model.BillStatus
import com.sitesight.hybrid.model.Bills
import com.sitesight.hybrid.model.ChatThreadRef
import com.sitesight.hybrid.model.InventoryCatalog
import com.sitesight.hybrid.model.InventoryStockItem
import com.sitesight.hybrid.model.LineKinds
import com.sitesight.hybrid.model.formatCentsUsd
import java.util.Locale

private fun dollarsText(cents: Long): String = String.format(Locale.US, "%.2f", cents / 100.0)

@Composable
fun BillsScreen(state: SiteSightUiState, vm: SiteSightViewModel) {
    var picking by remember { mutableStateOf(false) }
    var expanded by remember { mutableStateOf<String?>(null) }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) { SectionLabel("Bills") }
                GradientButton(
                    onClick = { picking = true },
                    shape = RoundedCornerShape(14.dp),
                ) {
                    Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("New bill")
                }
            }
        }
        if (state.bills.isEmpty()) item { EmptyState("No bills yet", "Tap New bill or the bill icon in a chat.") }
        items(state.bills, key = { it.id }) { bill ->
            val sent = bill.status == BillStatus.SENT
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = frostedCardColors(),
                border = frostedBorder(),
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        if (sent) {
                            expanded = if (expanded == bill.id) null else bill.id
                        } else {
                            vm.editBill(bill)
                        }
                    },
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        InitialsAvatar(bill.customerName.ifBlank { bill.customerEmail }, SiteSightColors.Sky, 38.dp)
                        Column(modifier = Modifier.weight(1f)) {
                            Text(bill.customerName.ifBlank { "Customer" }, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(shortTime(bill.sentAt ?: bill.createdAt), fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            Text(formatCentsUsd(bill.totalCents), fontWeight = FontWeight.Bold, color = SiteSightColors.Emerald)
                            StatusPill(
                                if (sent) "Sent" else "Draft",
                                if (sent) SiteSightColors.SageSurface else SiteSightColors.AmberSurface,
                                if (sent) SiteSightColors.OnDeviceText else SiteSightColors.PendingText,
                            )
                        }
                    }
                    if (expanded == bill.id) BillCard(bill)
                }
            }
        }
    }
    if (picking) {
        ClientPickerDialog(
            clients = state.contractorClients,
            onDismiss = { picking = false },
            onPick = { ref ->
                picking = false
                vm.startNewBill(ref)
            },
        )
    }
}

@Composable
private fun ClientPickerDialog(clients: List<ChatThreadRef>, onDismiss: () -> Unit, onPick: (ChatThreadRef) -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Bill which client?", fontWeight = FontWeight.Bold) },
        text = {
            if (clients.isEmpty()) {
                Text("No clients yet. They appear after a call or chat.", color = SiteSightColors.TextSecondary)
            } else {
                LazyColumn(modifier = Modifier.heightIn(max = 360.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(clients, key = { it.threadId }) { ref ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = SiteSightColors.SageSurface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { onPick(ref) },
                        ) {
                            Row(modifier = Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                InitialsAvatar(ref.customerName.ifBlank { ref.customerEmail }, SiteSightColors.Emerald, 32.dp)
                                Column {
                                    Text(ref.customerName.ifBlank { "Customer" }, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
fun BillEditorDialog(draft: BillDraft, state: SiteSightUiState, vm: SiteSightViewModel) {
    var editingIndex by remember { mutableIntStateOf(-1) }
    var pickingInventory by remember { mutableStateOf(false) }
    var custom by remember(draft.id) { mutableStateOf("") }
    val speak = rememberSpeechInput("Say an item, like breaker 1, 50 dollars") { spoken ->
        custom = spoken
        vm.parseCustomItems(spoken)
    }
    Dialog(onDismissRequest = vm::closeBillEditor, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(color = Color.White, modifier = Modifier.fillMaxSize()) {
            Column(modifier = Modifier.fillMaxSize().imePadding()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 8.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = vm::closeBillEditor) { Icon(Icons.Rounded.Close, contentDescription = "Close") }
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Bill", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text(draft.ref.customerName.ifBlank { "Customer" }, fontSize = 12.sp, color = SiteSightColors.TextSecondary)
                    }
                    Text(formatCentsUsd(draft.totalCents), fontWeight = FontWeight.Bold, fontSize = 20.sp, color = SiteSightColors.Emerald)
                    Spacer(Modifier.width(12.dp))
                }
                LazyColumn(
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    itemsIndexed(draft.lines) { index, line ->
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = if (line.kind == LineKinds.LABOR) SiteSightColors.SkySurface else SiteSightColors.SageSurface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { editingIndex = index },
                        ) {
                            Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(line.label.ifBlank { "Untitled" }, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "${Bills.quantityText(line.qty)}${if (line.kind == LineKinds.LABOR) " h" else ""} × ${formatCentsUsd(line.unitCents)}",
                                        fontSize = 12.sp,
                                        color = SiteSightColors.TextSecondary,
                                    )
                                }
                                Text(formatCentsUsd(line.lineCents), fontWeight = FontWeight.Bold)
                                Icon(Icons.Rounded.Edit, contentDescription = "Edit", tint = SiteSightColors.TextSecondary, modifier = Modifier.padding(start = 8.dp).size(18.dp))
                            }
                        }
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { pickingInventory = true }, shape = RoundedCornerShape(12.dp)) {
                                Icon(Icons.Rounded.Inventory2, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("From inventory")
                            }
                            OutlinedButton(
                                onClick = {
                                    vm.updateBillDraft(draft.copy(lines = draft.lines + BillLineItem("", 1.0, 0L)))
                                    editingIndex = draft.lines.size
                                },
                                shape = RoundedCornerShape(12.dp),
                            ) { Text("Blank line") }
                        }
                    }
                    item {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            OutlinedTextField(
                                value = custom,
                                onValueChange = { custom = it },
                                placeholder = { Text("breaker 1, \$50") },
                                singleLine = true,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.weight(1f),
                            )
                            IconButton(onClick = speak) { Icon(Icons.Rounded.Mic, contentDescription = "Say items", tint = SiteSightColors.Sky) }
                            GradientButton(
                                onClick = {
                                    vm.parseCustomItems(custom)
                                    custom = ""
                                },
                                enabled = custom.isNotBlank() && !draft.isParsing,
                                gradient = AuroraPalette.VioletGradient,
                                shape = RoundedCornerShape(12.dp),
                            ) { Text(if (draft.isParsing) "…" else "Add") }
                        }
                        draft.parseError?.let { Text(it, color = SiteSightColors.DangerText, fontSize = 12.sp) }
                    }
                    item {
                        OutlinedTextField(
                            value = draft.notes,
                            onValueChange = { vm.updateBillDraft(draft.copy(notes = it)) },
                            label = { Text("Notes") },
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    OutlinedButton(onClick = vm::saveBillDraft, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f)) {
                        Icon(Icons.Rounded.Save, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Save draft")
                    }
                    GradientButton(
                        onClick = vm::sendBill,
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.weight(1f),
                    ) { Text("Send ${formatCentsUsd(draft.totalCents)}", fontWeight = FontWeight.Bold) }
                }
            }
        }
    }
    val editing = draft.lines.getOrNull(editingIndex)
    if (editing != null) {
        LineEditDialog(
            line = editing,
            onDismiss = { editingIndex = -1 },
            onSave = { updated ->
                vm.updateBillDraft(draft.copy(lines = draft.lines.mapIndexed { i, l -> if (i == editingIndex) updated else l }))
                editingIndex = -1
            },
            onDelete = {
                vm.updateBillDraft(draft.copy(lines = draft.lines.filterIndexed { i, _ -> i != editingIndex }))
                editingIndex = -1
            },
            onSaveToInventory = if (editing.kind != LineKinds.LABOR) ({ updated -> vm.saveLineToInventory(updated) }) else null,
        )
    }
    if (pickingInventory) {
        InventoryPickerDialog(
            items = state.inventoryCatalog,
            myTrade = state.activePro?.primaryTrade,
            onDismiss = { pickingInventory = false },
            onPick = { item ->
                vm.addInventoryLine(item)
                pickingInventory = false
            },
            onSaveItem = vm::saveInventoryItem,
        )
    }
}

@Composable
private fun LineEditDialog(
    line: BillLineItem,
    onDismiss: () -> Unit,
    onSave: (BillLineItem) -> Unit,
    onDelete: () -> Unit,
    onSaveToInventory: ((BillLineItem) -> Unit)?,
) {
    val isLabor = line.kind == LineKinds.LABOR
    var label by remember(line) { mutableStateOf(line.label) }
    var qty by remember(line) { mutableStateOf(Bills.quantityText(line.qty)) }
    var price by remember(line) { mutableStateOf(dollarsText(line.unitCents)) }
    val parsedQty = qty.trim().toDoubleOrNull()?.takeIf { it > 0 }
    val parsedPrice = Bills.parseDollarsToCents(price)
    val updated = if (parsedQty != null && parsedPrice != null && label.isNotBlank()) line.copy(label = label.trim(), qty = parsedQty, unitCents = parsedPrice) else null
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (isLabor) "Labor" else "Item", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = label, onValueChange = { label = it }, label = { Text("Label") }, singleLine = true)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = qty,
                        onValueChange = { qty = it },
                        label = { Text(if (isLabor) "Hours" else "Qty") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = price,
                        onValueChange = { price = it },
                        label = { Text(if (isLabor) "Rate \$/h" else "Price \$") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.weight(1f),
                    )
                }
                updated?.let { Text("Line total ${formatCentsUsd(it.lineCents)}", color = SiteSightColors.Emerald, fontWeight = FontWeight.SemiBold) }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = onDelete) {
                        Icon(Icons.Rounded.Delete, contentDescription = null, tint = SiteSightColors.Coral, modifier = Modifier.size(18.dp))
                        Text("Delete", color = SiteSightColors.Coral)
                    }
                    if (onSaveToInventory != null && updated != null) {
                        TextButton(onClick = { onSaveToInventory(updated) }) { Text("Save to inventory") }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = updated != null, onClick = { updated?.let(onSave) }) { Text("Done") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
private fun InventoryPickerDialog(
    items: List<InventoryStockItem>,
    myTrade: com.sitesight.hybrid.model.ServiceTrade?,
    onDismiss: () -> Unit,
    onPick: (InventoryStockItem) -> Unit,
    onSaveItem: (InventoryStockItem) -> Unit,
) {
    var query by remember { mutableStateOf("") }
    var mineOnly by remember { mutableStateOf(myTrade != null) }
    var editing by remember { mutableStateOf<InventoryStockItem?>(null) }
    val shown = InventoryCatalog.search(items, if (mineOnly) myTrade else null, query)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Inventory", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = query, onValueChange = { query = it }, placeholder = { Text("Search") }, singleLine = true)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (myTrade != null) {
                        FilterChip(selected = mineOnly, onClick = { mineOnly = !mineOnly }, label = { Text(myTrade.displayLabel) })
                    }
                    TextButton(onClick = { editing = InventoryStockItem(serviceType = myTrade ?: com.sitesight.hybrid.model.ServiceTrade.HVAC) }) {
                        Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Text("New item")
                    }
                }
                LazyColumn(modifier = Modifier.heightIn(max = 340.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    items(shown, key = { it.id.ifBlank { it.sku } }) { item ->
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(SiteSightColors.SageSurface, RoundedCornerShape(10.dp))
                                .clickable { onPick(item) }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(item.name, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                Text(item.sku, fontSize = 11.sp, color = SiteSightColors.TextSecondary)
                            }
                            Text(formatCentsUsd(item.unitPriceCents), fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            IconButton(onClick = { editing = item }) {
                                Icon(Icons.Rounded.Edit, contentDescription = "Edit item", modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("Close") } },
    )
    editing?.let { item ->
        InventoryItemDialog(
            item = item,
            onDismiss = { editing = null },
            onSave = { saved ->
                onSaveItem(saved)
                editing = null
            },
        )
    }
}

@Composable
private fun InventoryItemDialog(item: InventoryStockItem, onDismiss: () -> Unit, onSave: (InventoryStockItem) -> Unit) {
    var name by remember(item) { mutableStateOf(item.name) }
    var price by remember(item) { mutableStateOf(if (item.unitPriceCents > 0) dollarsText(item.unitPriceCents) else "") }
    val cents = Bills.parseDollarsToCents(price)
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (item.id.isBlank()) "New item" else "Edit item", fontWeight = FontWeight.Bold) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name") }, singleLine = true)
                OutlinedTextField(
                    value = price,
                    onValueChange = { price = it },
                    label = { Text("Price \$") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
            }
        },
        confirmButton = {
            TextButton(
                enabled = name.isNotBlank() && cents != null,
                onClick = { if (cents != null) onSave(item.copy(name = name.trim(), unitPriceCents = cents)) },
            ) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
