package com.example

import com.example.data.cloud.CloudCreateBarcodeRequest
import com.example.data.cloud.CloudCreateBatchRequest
import com.example.data.cloud.CloudEntityProfileMode
import com.example.data.cloud.CloudOnboardingBootstrapRequest
import com.example.data.cloud.CloudUpdateNotificationPreferencesRequest
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.MizanIsoCurrencies
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.cloud.Wave2bNotificationCatalog
import com.example.ui.viewmodel.CloudBatchesNotificationsViewModel
import com.example.ui.viewmodel.CloudOnboardingTeamViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest

/**
 * Wave 2B-2 Android Cloud UX Verification Suite:
 * 1. Wave 2A: /me/workspaces, 3-mode onboarding bootstrap (explicit ISO-4217 currency, Idempotency-Key, X-Request-Hash).
 * 2. Wave 2A: One-time invite_token memory wipe on dismiss/switch/sign-out, revoke, accept, 409 LAST_ACTIVE_OWNER_PROTECTED.
 * 3. Wave 2B: Barcode URL-encoding lookup, packaging numerator/denominator attach, batch date validation, FEFO preview.
 * 4. Wave 2B + P1-A: Notification prefs keeping SECURITY_ALERT & in_app locked true when global_enabled=false, evaluate-alerts, read/dismiss/read-all.
 * 5. Concurrency & Session Guards: UID-A -> UID-B cancels stale inFlightJob, delayed A never overwrites B, blank UID fails closed (0 HTTP calls).
 * 6. Room v8 schema (8.json) remains bit-for-bit frozen.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class Wave2b2AndroidCloudUxTest {

    private val baseUrl = "https://api.mizan.example"
    private val aeA = "11111111-1111-4111-8111-111111111111"
    private val aeB = "22222222-2222-4222-8222-222222222222"
    private val wsA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    private val itemA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
    private val whA = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    private val invA = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
    private val memA = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
    private val notif1 = "12121212-1212-4121-8121-121212121212"
    private val notif2 = "34343434-3434-4343-8343-343434343434"

    private fun buildClient(
        transport: RestHttpTransport,
        token: String? = "valid-firebase-id-token-0123456789"
    ): MizanBackendRestClient = MizanBackendRestClient(
        baseUrlProvider = { baseUrl },
        bearerTokenProvider = { token },
        transport = transport
    )

    @Test
    fun onboarding_supportsAllThreeModes_withExplicitCurrencyAndIdempotencyHash() = runBlocking {
        val captured = mutableListOf<RestHttpRequest>()
        val client = buildClient(
            object : RestHttpTransport {
                override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
                    captured.add(request)
                    return when {
                        request.method == "GET" && request.url.endsWith("/api/v1/me/workspaces") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"requires_onboarding":true,"principal":null,"workspaces":[],"pending_invitations":[]}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/api/v1/onboarding/bootstrap") -> {
                            val mode = when {
                                request.bodyJson?.contains("PERSONAL") == true -> "PERSONAL"
                                request.bodyJson?.contains("ENTERPRISE") == true -> "ENTERPRISE"
                                else -> "SMALL_BUSINESS"
                            }
                            RestHttpResponse(
                                201,
                                """{"ok":true,"data":{"workspace":{"id":"$wsA","display_name":"WS"},"accounting_entity":{"id":"$aeA","display_name":"Entity $mode","entity_profile_mode":"$mode","base_currency_code":"YER","base_currency_minor_unit_scale":2},"role_code":"owner","coa_accounts_created":12,"fiscal_periods_created":12,"replayed":false}}"""
                            )
                        }
                        else -> RestHttpResponse(404, """{"error":{"code":"NOT_FOUND_OR_FORBIDDEN","message":"Not found"}}""")
                    }
                }
            }
        )
        val vm = CloudOnboardingTeamViewModel(client)

        assertTrue(vm.loadWorkspaces("uid-new-user").isSuccess)
        assertTrue(vm.uiState.value.requiresOnboarding)

        // Missing currency must fail closed locally with zero HTTP call
        val callsBefore = captured.size
        val badRes = vm.bootstrapEntity(
            uid = "uid-new-user",
            request = CloudOnboardingBootstrapRequest(
                entityName = "No Currency",
                entityProfileMode = CloudEntityProfileMode.PERSONAL,
                baseCurrencyCode = ""
            ),
            idempotencyKey = "idem-no-currency-01"
        )
        assertTrue(badRes.isFailure)
        assertEquals(callsBefore, captured.size)

        // Supported ISO currencies mirror backend catalog
        assertEquals(3, MizanIsoCurrencies.find("KWD")?.minorUnitScale)
        assertEquals(0, MizanIsoCurrencies.find("JPY")?.minorUnitScale)
        assertEquals(2, MizanIsoCurrencies.find("YER")?.minorUnitScale)

        for ((mode, cur) in listOf(
            CloudEntityProfileMode.PERSONAL to "YER",
            CloudEntityProfileMode.SMALL_BUSINESS to "SAR",
            CloudEntityProfileMode.ENTERPRISE to "JPY"
        )) {
            val res = vm.bootstrapEntity(
                uid = "uid-new-user",
                request = CloudOnboardingBootstrapRequest(
                    entityName = "Entity ${mode.wireValue}",
                    entityProfileMode = mode,
                    baseCurrencyCode = cur,
                    legalName = if (mode == CloudEntityProfileMode.ENTERPRISE) "Acme Corp" else null,
                    taxNumber = if (mode == CloudEntityProfileMode.ENTERPRISE) "TAX-001" else null
                ),
                idempotencyKey = "idem-${mode.wireValue}-0001"
            )
            assertTrue(res.isSuccess)
            val postReq = captured.last()
            assertEquals("POST", postReq.method)
            assertEquals("idem-${mode.wireValue}-0001", postReq.headers["Idempotency-Key"])
            val hash = postReq.headers["X-Request-Hash"].orEmpty()
            assertEquals(64, hash.length)
            assertTrue(postReq.bodyJson.orEmpty().contains("\"base_currency_code\":\"$cur\""))
            assertFalse(postReq.bodyJson.orEmpty().contains("\"base_currency_code\":\"USD\""))
        }
    }

    @Test
    fun team_oneTimeInviteTokenWiped_andLastActiveOwner409Surfaced() = runBlocking {
        val client = buildClient(
            object : RestHttpTransport {
                override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
                    return when {
                        request.method == "POST" && request.url.endsWith("/invitations") -> RestHttpResponse(
                            201,
                            """{"ok":true,"resource_id":"$invA","data":{"id":"$invA","workspace_id":"$wsA","accounting_entity_id":"$aeA","invited_email":"member@mizan.test","role_code":"accountant","status":"PENDING","expires_at":"2026-12-31T00:00:00Z","created_at":"2026-12-18T00:00:00Z","invite_token":"secret-one-time-token-999999","token_redacted_on_replay":false,"replayed":false}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/invitations/$invA/revoke") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"id":"$invA","status":"REVOKED"}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/api/v1/invitations/accept") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"invitation_id":"$invA","workspace_id":"$wsA","accounting_entity_id":"$aeA","accounting_entity_name":"Alpha","entity_profile_mode":"SMALL_BUSINESS","base_currency_code":"SAR","role_code":"accountant","membership_id":"$memA","principal_id":"p-1","status":"ACCEPTED"}}"""
                        )
                        request.method == "PATCH" && request.url.endsWith("/members/$memA") -> RestHttpResponse(
                            409,
                            """{"error":{"code":"CONFLICT","message":"Cannot demote the last active owner.","details":{"conflict_reason":"LAST_ACTIVE_OWNER_PROTECTED"}}}"""
                        )
                        else -> RestHttpResponse(404, """{"error":{"code":"NOT_FOUND_OR_FORBIDDEN","message":"Not found"}}""")
                    }
                }
            }
        )
        val vm = CloudOnboardingTeamViewModel(client)

        val invRes = vm.inviteMember(
            uid = "uid-owner",
            accountingEntityId = aeA,
            invitedEmail = "member@mizan.test",
            roleCode = "accountant",
            expiresInHours = 72,
            idempotencyKey = "idem-inv-0001"
        )
        assertTrue(invRes.isSuccess)
        assertEquals("secret-one-time-token-999999", vm.uiState.value.createdInviteToken)
        // Stored list record NEVER keeps the raw token
        assertNull(vm.uiState.value.invitations.first().oneTimeInviteToken)

        // Dismiss clears ephemeral token from memory
        vm.dismissCreatedInviteToken()
        assertNull(vm.uiState.value.createdInviteToken)

        // Revoke updates status
        val revRes = vm.revokeTeamInvitation("uid-owner", aeA, invA)
        assertTrue(revRes.isSuccess)
        assertEquals("REVOKED", vm.uiState.value.invitations.first().status)

        // Last active owner protection surfaced with exact detailCode
        val demoteRes = vm.updateTeamMember("uid-owner", aeA, memA, roleCode = "viewer")
        assertTrue(demoteRes.isFailure)
        assertEquals("CONFLICT", vm.uiState.value.errorCode)
        assertEquals("LAST_ACTIVE_OWNER_PROTECTED", vm.uiState.value.errorDetailCode)

        // Accept invitation updates selectedEntityId
        val accRes = vm.acceptTeamInvitation("uid-invitee", "secret-one-time-token-999999")
        assertTrue(accRes.isSuccess)
        assertEquals(aeA, vm.uiState.value.selectedEntityId)
    }

    @Test
    fun batches_barcodeLookupEncoding_dateValidation_andFefoPreview() = runBlocking {
        val captured = mutableListOf<RestHttpRequest>()
        val client = buildClient(
            object : RestHttpTransport {
                override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
                    captured.add(request)
                    return when {
                        request.method == "GET" && request.url.contains("/items/by-barcode/") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"barcode":{"id":"bc-1","accounting_entity_id":"$aeA","item_id":"$itemA","barcode":"628 12345","barcode_format":"EAN13","is_primary":true,"package_name":"Carton 12","uom_id":null,"conversion_numerator":"12","conversion_denominator":"1","unit_price_minor":"2400","unit_cost_minor":"1800","is_active":true,"created_at_utc":"2026-06-01T00:00:00Z"},"item":{"id":"$itemA","accounting_entity_id":"$aeA","sku":"SKU-01","name":"Olive Oil","uom_id":"u-1","valuation_method":"WAVG","track_batches":true,"track_expiry":true,"expiry_policy":"WARN","min_stock_scaled":"500","is_active":true}}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/items/$itemA/barcodes") -> RestHttpResponse(
                            201,
                            """{"ok":true,"data":{"id":"bc-2","accounting_entity_id":"$aeA","item_id":"$itemA","barcode":"6289999999991","barcode_format":"EAN13","is_primary":false,"package_name":"Pack 6","uom_id":null,"conversion_numerator":"6","conversion_denominator":"1","unit_price_minor":"1250","is_active":true,"created_at_utc":"2026-06-01T00:00:00Z"}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/batches") -> RestHttpResponse(
                            201,
                            """{"ok":true,"data":{"id":"bat-1","accounting_entity_id":"$aeA","item_id":"$itemA","warehouse_id":"$whA","lot_number":"LOT-2026-01","status":"ACTIVE","quantity_on_hand_scaled":"1000","reserved_quantity_scaled":"0","unit_scale":2,"production_date":"2026-01-01","received_date":"2026-01-10","expiry_date":"2026-12-31","supplier_party_id":null,"source_document_type":null,"source_document_id":null,"created_at_utc":"2026-01-10T00:00:00Z","updated_at_utc":"2026-01-10T00:00:00Z"}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/batches/fefo-allocate-preview") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"item_id":"$itemA","requested_quantity_scaled":"1500","allocated_quantity_scaled":"1000","remaining_unallocated_scaled":"500","allocations":[{"batch_id":"bat-1","lot_number":"LOT-2026-01","warehouse_id":"$whA","expiry_date":"2026-12-31","status":"ACTIVE","available_quantity_scaled":"1000","allocated_quantity_scaled":"1000","is_expired":false,"warning":null}],"expiry_policy":"WARN","has_expired_batches":false,"blocked":false,"message":"Partial allocation"}}"""
                        )
                        else -> RestHttpResponse(404, """{"error":{"code":"NOT_FOUND_OR_FORBIDDEN","message":"Not found"}}""")
                    }
                }
            }
        )
        val vm = CloudBatchesNotificationsViewModel(client)

        val lookupRes = vm.lookupBarcode("uid-op", aeA, "628 12345")
        assertTrue(lookupRes.isSuccess)
        assertTrue(captured.last().url.endsWith("/items/by-barcode/628%2012345"))
        assertEquals("12", lookupRes.getOrNull()?.barcode?.conversionNumerator)

        val bcRes = vm.registerItemBarcode(
            uid = "uid-op",
            accountingEntityId = aeA,
            itemId = itemA,
            request = CloudCreateBarcodeRequest(
                barcode = "6289999999991",
                packageName = "Pack 6",
                conversionNumerator = "6",
                conversionDenominator = "1",
                unitPriceMinor = "1250"
            ),
            idempotencyKey = "idem-bc-00001"
        )
        assertTrue(bcRes.isSuccess)
        assertEquals(64, captured.last().headers["X-Request-Hash"]?.length)

        // Client-side validation rejects expiry_date < production_date with ZERO HTTP calls
        val beforeBad = captured.size
        val badBatch = vm.createCloudBatch(
            uid = "uid-op",
            accountingEntityId = aeA,
            request = CloudCreateBatchRequest(
                itemId = itemA,
                warehouseId = whA,
                lotNumber = "LOT-BAD",
                quantityOnHandScaled = "100",
                unitScale = 2,
                productionDate = "2026-06-10",
                receivedDate = "2026-06-11",
                expiryDate = "2026-06-01"
            ),
            idempotencyKey = "idem-batch-bad-1"
        )
        assertTrue(badBatch.isFailure)
        assertEquals(beforeBad, captured.size)

        val goodBatch = vm.createCloudBatch(
            uid = "uid-op",
            accountingEntityId = aeA,
            request = CloudCreateBatchRequest(
                itemId = itemA,
                warehouseId = whA,
                lotNumber = "LOT-2026-01",
                quantityOnHandScaled = "1000",
                unitScale = 2,
                productionDate = "2026-01-01",
                receivedDate = "2026-01-10",
                expiryDate = "2026-12-31"
            ),
            idempotencyKey = "idem-batch-good-1"
        )
        assertTrue(goodBatch.isSuccess)

        val fefo = vm.runFefoPreview("uid-op", aeA, itemA, "1500")
        assertTrue(fefo.isSuccess)
        assertEquals("1000", fefo.getOrNull()?.allocatedQuantityScaled)
        assertEquals("500", fefo.getOrNull()?.remainingUnallocatedScaled)
    }

    @Test
    fun onboardingBootstrap_failsClosed_whenBaseCurrencyMinorUnitScaleMissing_con13() = runBlocking {
        val client = buildClient(
            object : RestHttpTransport {
                override suspend fun execute(request: RestHttpRequest): RestHttpResponse =
                    RestHttpResponse(
                        201,
                        """{"ok":true,"data":{"workspace":{"id":"$wsA","display_name":"WS"},"accounting_entity":{"id":"$aeA","display_name":"Entity","entity_profile_mode":"SMALL_BUSINESS","base_currency_code":"KWD"},"role_code":"owner","coa_accounts_created":12,"fiscal_periods_created":12,"replayed":false}}"""
                    )
            }
        )
        val vm = CloudOnboardingTeamViewModel(client)
        val res = vm.bootstrapEntity(
            uid = "uid-owner",
            request = CloudOnboardingBootstrapRequest(
                entityName = "Entity",
                entityProfileMode = CloudEntityProfileMode.SMALL_BUSINESS,
                baseCurrencyCode = "KWD",
                countryCode = "KW"
            ),
            idempotencyKey = "idem-con13-fail-1"
        )
        assertTrue(res.isFailure)
        assertEquals("INVALID_CURRENCY_SCALE", vm.uiState.value.errorCode)
    }

    @Test
    fun lookupBarcode_enforcesEntityIsolation_rbacErrors_encoding_andZeroStockWrites() = runBlocking {
        val captured = mutableListOf<RestHttpRequest>()
        val client = buildClient(
            object : RestHttpTransport {
                override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
                    captured.add(request)
                    return when {
                        request.method == "GET" && request.url.contains("/entities/$aeA/items/by-barcode/") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"barcode":{"id":"bc-a","accounting_entity_id":"$aeA","item_id":"$itemA","barcode":"628/ABC 99","barcode_format":"CODE128","is_primary":true,"package_name":"Box 6","uom_id":null,"conversion_numerator":"6","conversion_denominator":"1","unit_price_minor":"1500","unit_cost_minor":"1000","is_active":true,"created_at_utc":"2026-06-01T00:00:00Z"},"item":{"id":"$itemA","accounting_entity_id":"$aeA","sku":"SKU-A","name":"Item A","uom_id":"u-1","valuation_method":"WAVG","track_batches":true,"track_expiry":true,"expiry_policy":"WARN","min_stock_scaled":"500","is_active":true}}}"""
                        )
                        request.method == "GET" && request.url.contains("/entities/$aeB/items/by-barcode/MISSING404") -> RestHttpResponse(
                            404,
                            """{"error":{"code":"NOT_FOUND_OR_FORBIDDEN","message":"Barcode not found in entity B."}}"""
                        )
                        request.method == "GET" && request.url.contains("/entities/$aeB/items/by-barcode/FORBIDDEN403") -> RestHttpResponse(
                            403,
                            """{"error":{"code":"FORBIDDEN","message":"Missing inventory.read permission."}}"""
                        )
                        request.method == "GET" && request.url.contains("/entities/$aeB/items/by-barcode/") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"barcode":{"id":"bc-b","accounting_entity_id":"$aeB","item_id":"item-b","barcode":"777111","barcode_format":"EAN13","is_primary":true,"package_name":null,"uom_id":null,"conversion_numerator":"1","conversion_denominator":"1","unit_price_minor":"900","unit_cost_minor":"600","is_active":true,"created_at_utc":"2026-06-01T00:00:00Z"},"item":{"id":"item-b","accounting_entity_id":"$aeB","sku":"SKU-B","name":"Item B","uom_id":"u-2","valuation_method":"FIFO","track_batches":false,"track_expiry":false,"expiry_policy":"ALLOW","min_stock_scaled":"0","is_active":true}}}"""
                        )
                        else -> RestHttpResponse(404, """{"error":{"code":"NOT_FOUND","message":"Not found"}}""")
                    }
                }
            }
        )
        val vm = CloudBatchesNotificationsViewModel(client)

        // Blank UID fails closed with zero HTTP calls
        val blankUidRes = vm.lookupBarcode("", aeA, "628123")
        assertTrue(blankUidRes.isFailure)
        assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.errorCode)
        assertEquals(0, captured.size)

        // Blank barcode fails closed with zero HTTP calls
        val blankBarcodeRes = vm.lookupBarcode("uid-op", aeA, "   ")
        assertTrue(blankBarcodeRes.isFailure)
        assertEquals(0, captured.size)

        // Trimmed & percent-encoded lookup against entity A
        val resA = vm.lookupBarcode("uid-op", aeA, "  628/ABC 99  ")
        assertTrue(resA.isSuccess)
        assertTrue(captured.last().url.endsWith("/api/v1/entities/$aeA/items/by-barcode/628%2FABC%2099"))
        assertEquals(aeA, vm.uiState.value.lookupResult?.item?.accountingEntityId)
        assertEquals("SKU-A", vm.uiState.value.lookupResult?.item?.sku)

        // Entity B lookup is strictly scoped to aeB and updates state cleanly
        val resB = vm.lookupBarcode("uid-op", aeB, "777111")
        assertTrue(resB.isSuccess)
        assertTrue(captured.last().url.endsWith("/api/v1/entities/$aeB/items/by-barcode/777111"))
        assertEquals(aeB, vm.uiState.value.lookupResult?.item?.accountingEntityId)
        assertEquals("SKU-B", vm.uiState.value.lookupResult?.item?.sku)

        // 403 RBAC failure surfaces structured error and clears previous lookupResult
        val err403 = vm.lookupBarcode("uid-op", aeB, "FORBIDDEN403")
        assertTrue(err403.isFailure)
        assertNull(vm.uiState.value.lookupResult)
        assertEquals("FORBIDDEN", vm.uiState.value.errorCode)
        assertTrue(vm.uiState.value.errorMessage.orEmpty().contains("inventory.read"))

        // 404 Not Found surfaces structured error and keeps lookupResult null
        val err404 = vm.lookupBarcode("uid-op", aeB, "MISSING404")
        assertTrue(err404.isFailure)
        assertNull(vm.uiState.value.lookupResult)
        assertEquals("NOT_FOUND_OR_FORBIDDEN", vm.uiState.value.errorCode)

        // Strictly read-only: ZERO stock/batch POST/PUT/PATCH/DELETE calls
        assertTrue(captured.isNotEmpty())
        assertTrue(captured.all { it.method == "GET" })
    }

    @Test
    fun notifications_keepsSecurityAlertAndInAppLocked_whenGlobalDisabled_andTracksUnread() = runBlocking {
        var lastPutBody: String? = null
        val client = buildClient(
            object : RestHttpTransport {
                override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
                    return when {
                        request.method == "PUT" && request.url.contains("/me/notification-preferences") -> {
                            lastPutBody = request.bodyJson
                            RestHttpResponse(
                                200,
                                """{"ok":true,"data":{"principal_id":"p-1","accounting_entity_id":"$aeA","global_enabled":false,"expiry_alerts_enabled":true,"expiry_lead_days":[15,7],"reminder_time_local":"08:30","timezone":"Asia/Riyadh","quiet_hours_start":null,"quiet_hours_end":null,"categories":{"SECURITY_ALERT":true,"BATCH_EXPIRING":false},"channels":{"in_app":true,"email":false,"sms":false,"browser_push":false},"updated_at_utc":"2026-06-05T10:00:00Z"}}"""
                            )
                        }
                        request.method == "POST" && request.url.endsWith("/notifications/evaluate-alerts") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"accounting_entity_id":"$aeA","evaluated_at_utc":"2026-06-05T10:01:00Z","alerts_generated_count":0,"alerts":[],"channel_results":{"in_app":{"attempted":true,"status":"DELIVERED","reason":"Operational alerts disabled; mandatory SECURITY_ALERT remains active on in_app"},"email":{"attempted":false,"status":"PROVIDER_NOT_CONFIGURED"}}}}"""
                        )
                        request.method == "GET" && request.url.contains("/me/notifications") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":[{"id":"$notif1","principal_id":"p-1","accounting_entity_id":"$aeA","category":"SECURITY_ALERT","severity":"CRITICAL","title":"New Login","body":"Device login","dedupe_key":"sec-1","status":"unread","read_at_utc":null,"dismissed_at_utc":null,"created_at_utc":"2026-06-05T10:00:00Z"},{"id":"$notif2","principal_id":"p-1","accounting_entity_id":"$aeA","category":"BATCH_EXPIRING","severity":"WARNING","title":"Lot Exp","body":"Soon","dedupe_key":"bat-1","status":"unread","read_at_utc":null,"dismissed_at_utc":null,"created_at_utc":"2026-06-05T09:00:00Z"}]}"""
                        )
                        request.method == "POST" && request.url.endsWith("/$notif1/read") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"id":"$notif1","principal_id":"p-1","accounting_entity_id":"$aeA","category":"SECURITY_ALERT","severity":"CRITICAL","title":"New Login","body":"Device login","dedupe_key":"sec-1","status":"read","read_at_utc":"2026-06-05T10:05:00Z","dismissed_at_utc":null,"created_at_utc":"2026-06-05T10:00:00Z"}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/$notif2/dismiss") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"id":"$notif2","principal_id":"p-1","accounting_entity_id":"$aeA","category":"BATCH_EXPIRING","severity":"WARNING","title":"Lot Exp","body":"Soon","dedupe_key":"bat-1","status":"dismissed","read_at_utc":null,"dismissed_at_utc":"2026-06-05T10:06:00Z","created_at_utc":"2026-06-05T09:00:00Z"}}"""
                        )
                        request.method == "POST" && request.url.endsWith("/read-all") -> RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"updated_count":1}}"""
                        )
                        else -> RestHttpResponse(404, """{"error":{"code":"NOT_FOUND_OR_FORBIDDEN","message":"Not found"}}""")
                    }
                }
            }
        )
        val vm = CloudBatchesNotificationsViewModel(client)

        val prefRes = vm.savePreferences(
            uid = "uid-1",
            accountingEntityId = aeA,
            request = CloudUpdateNotificationPreferencesRequest(
                globalEnabled = false,
                categories = mapOf(Wave2bNotificationCatalog.LOCKED_CATEGORY to false, "BATCH_EXPIRING" to false),
                channels = mapOf(Wave2bNotificationCatalog.LOCKED_CHANNEL to false)
            )
        )
        assertTrue(prefRes.isSuccess)
        assertTrue(lastPutBody.orEmpty().contains("\"SECURITY_ALERT\":true"))
        assertTrue(lastPutBody.orEmpty().contains("\"in_app\":true"))
        assertFalse(vm.uiState.value.preferences!!.globalEnabled)
        assertEquals(true, vm.uiState.value.preferences!!.categories["SECURITY_ALERT"])
        assertEquals(true, vm.uiState.value.preferences!!.channels["in_app"])

        val evalRes = vm.evaluateAlerts("uid-1", aeA)
        assertTrue(evalRes.isSuccess)
        assertEquals("DELIVERED", evalRes.getOrNull()?.channelResults?.get("in_app")?.status)
        assertEquals("PROVIDER_NOT_CONFIGURED", evalRes.getOrNull()?.channelResults?.get("email")?.status)
        assertEquals(2, vm.uiState.value.unreadCount)

        assertTrue(vm.markRead("uid-1", notif1).isSuccess)
        assertEquals(1, vm.uiState.value.unreadCount)
        assertTrue(vm.dismiss("uid-1", notif2).isSuccess)
        assertEquals(0, vm.uiState.value.unreadCount)
        assertTrue(vm.markAllRead("uid-1").isSuccess)
    }

    @Test
    fun sessionGuards_blankUidFailsClosed_andUidSwitchCancelsDelayedResponse() = runTest {
        val dispatcher = StandardTestDispatcher(testScheduler)
        Dispatchers.setMain(dispatcher)
        try {
            var callCount = 0
            val gateA = CompletableDeferred<RestHttpResponse>()
            val gateB = CompletableDeferred<RestHttpResponse>()
            val client = buildClient(
                object : RestHttpTransport {
                    override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
                        callCount++
                        return if (callCount == 1) gateA.await() else gateB.await()
                    }
                }
            )
            val vm = CloudOnboardingTeamViewModel(client)

            // Blank UID fails closed with ZERO network calls
            vm.launchRefreshWorkspaces("")
            advanceUntilIdle()
            assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.errorCode)
            assertEquals(0, callCount)

            // Launch UID-A (suspends on gateA), then switch immediately to UID-B (cancels A)
            vm.launchRefreshWorkspaces("uid-A")
            advanceUntilIdle()
            vm.launchRefreshWorkspaces("uid-B")
            advanceUntilIdle()

            // Complete B first, then resolve delayed A — A MUST NOT overwrite B
            gateB.complete(
                RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"requires_onboarding":false,"principal":{"id":"p-B","firebase_uid":"uid-B","username":"b","display_name":"User B","email":"b@mizan.test","preferred_timezone":"UTC"},"workspaces":[{"id":"ws-b","display_name":"Workspace B","workspace_type":"business","status":"active","role_code":"owner","membership_status":"active","created_at_utc":"2026-06-01T00:00:00Z","accounting_entities":[{"id":"$aeB","workspace_id":"ws-b","display_name":"Entity B","entity_type":"business","entity_profile_mode":"SMALL_BUSINESS","status":"active","setup_state":"configured","base_currency_code":"EUR","entity_timezone":"UTC","role_code":"owner","membership_status":"active"}]}],"pending_invitations":[]}}"""
                )
            )
            advanceUntilIdle()
            gateA.complete(
                RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"requires_onboarding":false,"principal":{"id":"p-A","firebase_uid":"uid-A","username":"a","display_name":"User A","email":"a@mizan.test","preferred_timezone":"UTC"},"workspaces":[{"id":"ws-a","display_name":"Workspace A","workspace_type":"business","status":"active","role_code":"owner","membership_status":"active","created_at_utc":"2026-06-01T00:00:00Z","accounting_entities":[{"id":"$aeA","workspace_id":"ws-a","display_name":"Entity A","entity_type":"business","entity_profile_mode":"PERSONAL","status":"active","setup_state":"configured","base_currency_code":"SAR","entity_timezone":"UTC","role_code":"owner","membership_status":"active"}]}],"pending_invitations":[]}}"""
                )
            )
            advanceUntilIdle()

            assertEquals("uid-B", vm.uiState.value.principal?.firebaseUid)
            assertEquals(aeB, vm.uiState.value.selectedEntityId)
            assertEquals("Entity B", vm.uiState.value.selectedEntity?.displayName)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun roomV8Schema_remainsBitForBitFrozen() {
        val candidates = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        )
        val schemaFile = candidates.firstOrNull { it.exists() }
        assertNotNull("Room v8 schema 8.json must exist", schemaFile)
        val bytes = schemaFile!!.readBytes()
        val sha256 = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        assertEquals(
            "c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d",
            sha256
        )
    }
}
