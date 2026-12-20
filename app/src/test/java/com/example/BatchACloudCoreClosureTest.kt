package com.example

import android.content.Context
import android.net.Uri
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestCreateCashAccountPayload
import com.example.data.cloud.RestCreateCustomerPayload
import com.example.data.cloud.RestCreateSupplierPayload
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.local.MizanDatabase
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.data.prefs.CloudLocalWriteBlockedException
import com.example.data.prefs.CloudLocalWriteGuard
import com.example.data.prefs.MizanPreferences
import com.example.data.repository.AdvancedAccountingRepository
import com.example.data.repository.BranchAndRecurringRepository
import com.example.data.repository.BusinessSizeProfile
import com.example.data.repository.CommercialRepository
import com.example.data.repository.CompanyProvisioningRepository
import com.example.data.repository.CreateBlankCompanyCommand
import com.example.data.repository.CreateRentalAssetCommand
import com.example.data.repository.DocumentAttachmentRepository
import com.example.data.repository.DocumentSequenceRepository
import com.example.data.repository.HrAndGovernanceRepository
import com.example.data.repository.ImportStagingRepository
import com.example.data.repository.InventoryAndGovernanceRepository
import com.example.data.repository.LedgerRepository
import com.example.data.repository.PartyStatementRepository
import com.example.data.repository.PosAndTradeRepository
import com.example.data.repository.ProvisionedCompanyResult
import com.example.data.repository.RentalLeaseRepository
import com.example.data.repository.SyncOutboxRepository
import com.example.data.seed.MizanDemoSeeder
import com.example.domain.model.AccountType
import com.example.domain.model.InvoiceLineCommand
import com.example.domain.model.InvoiceType
import com.example.domain.model.NormalBalance
import com.example.domain.model.PartyType
import com.example.domain.model.PaymentMethod
import com.example.domain.model.PostJournalEntryCommand
import com.example.domain.model.PostingDraftLine
import com.example.domain.model.SaveInvoiceDraftCommand
import com.example.domain.model.SaveJournalDraftCommand
import com.example.domain.security.PortableBackupManager
import com.example.ui.viewmodel.AccountBackupViewModel
import com.example.ui.viewmodel.Batch3CloudViewModel
import com.example.ui.viewmodel.CloudAuthSyncViewModel
import com.example.ui.viewmodel.InvoiceEditorViewModel
import com.example.ui.viewmodel.MizanErpViewModel
import com.example.ui.viewmodel.O2cCloudViewModel
import com.example.ui.viewmodel.OnboardingWizardViewModel
import com.example.ui.viewmodel.P2pInventoryCloudViewModel
import com.example.ui.viewmodel.TeamInvitesViewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.security.MessageDigest

/**
 * MIZANCOM ERP360 — Batch A (Android CLOUD Core P0-A) Verification Suite:
 * 1. Fail-closed CloudLocalWriteGuard across Repositories and ViewModels (0 Room writes, 0 onSuccess calls).
 * 2. LOCAL & DEMO mode regression safety (local Room writes/postings/drafts remain 100% operational).
 * 3. MizanPreferences ActiveCloudEntityState fail-closed activation and non-destructive sign-out clearing.
 * 4. Unified Cloud Entity Context across O2cCloudViewModel, P2pInventoryCloudViewModel, and Batch3CloudViewModel
 *    with company == null, strict workspaceId != accountingEntityId separation, and session/entity wipe.
 * 5. Frozen Room v8 schema (8.json) bit-for-bit fingerprint verification.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class BatchACloudCoreClosureTest {

    private lateinit var context: Context
    private lateinit var db: MizanDatabase
    private lateinit var seededCompany: ProvisionedCompanyResult
    private lateinit var periodId: String
    private lateinit var activeDate: String
    private lateinit var cashAccountId: String
    private lateinit var revenueAccountId: String
    private lateinit var arAccountId: String

    @Before
    fun setUp() = runBlocking {
        context = ApplicationProvider.getApplicationContext()
        db = Room.inMemoryDatabaseBuilder(context, MizanDatabase::class.java)
            .allowMainThreadQueries()
            .addCallback(object : RoomDatabase.Callback() {
                override fun onCreate(db: SupportSQLiteDatabase) {
                    super.onCreate(db)
                    MizanDatabase.installIntegrityTriggers(db)
                }

                override fun onOpen(db: SupportSQLiteDatabase) {
                    super.onOpen(db)
                    MizanDatabase.installIntegrityTriggers(db)
                }
            })
            .build()

        val provisioningRepo = CompanyProvisioningRepository(db, CloudLocalWriteGuard.ALLOW_LOCAL)
        seededCompany = provisioningRepo.createBlankCompany(
            CreateBlankCompanyCommand(
                ownerFullName = "Local Owner",
                ownerPin = "1234",
                legalNameAr = "شركة اختبار محلية",
                legalNameEn = "Local Test Entity",
                countryCode = "SA",
                baseCurrencyCode = "SAR",
                baseCurrencyNameAr = "ريال سعودي",
                baseCurrencyNameEn = "Saudi Riyal",
                baseCurrencySymbol = "ر.س",
                minorUnitScale = 2,
                businessSize = BusinessSizeProfile.ENTERPRISE,
                devicePrefix = "D99"
            )
        )
        val cid = seededCompany.company.id
        val period = db.ledgerDao().getFiscalPeriods(cid).first()
        periodId = period.id
        activeDate = period.startDate
        val accounts = db.ledgerDao().getAccounts(cid)
        cashAccountId = accounts.first { it.isPostable && it.code.startsWith("11") }.id
        arAccountId = accounts.first { it.isPostable && it.code.startsWith("12") }.id
        revenueAccountId = accounts.first { it.isPostable && it.accountType == AccountType.REVENUE.dbValue }.id
    }

    @After
    fun tearDown() {
        db.close()
    }

    @Test
    fun cloudModeGuard_blocksAllLocalRoomWritesAndNeverInvokesOnSuccess() = runBlocking {
        val cid = seededCompany.company.id
        val ownerId = seededCompany.ownerUser.id

        val beforeCompaniesCount = db.ledgerDao().countCompanies()
        val beforeAccountsCount = db.ledgerDao().getAccounts(cid).size
        val beforeJournalsCount = db.ledgerDao().getJournalEntries(cid).size
        val beforePostingsCount = db.ledgerDao().countPostingsForCompany(cid)
        val beforePartiesCount = db.commercialDao().observeParties(cid).first().size
        val beforeInvoicesCount = db.commercialDao().observeInvoices(cid).first().size
        val beforeAuditCount = db.ledgerDao().observeAuditLogs(cid).first().size
        val beforeDocCounter = db.commercialV6Dao().getDocumentCounter(cid, "MAIN", "INV", activeDate.take(4))

        val denyGuard = CloudLocalWriteGuard.DENY_CLOUD
        val ledgerDeny = LedgerRepository(db, denyGuard)
        val seqRepo = DocumentSequenceRepository(db, localWriteGuard = denyGuard) { "D99" }
        val advDeny = AdvancedAccountingRepository(db, ledgerDeny, denyGuard)
        val commDeny = CommercialRepository(db, ledgerDeny, seqRepo, denyGuard)
        val posDeny = PosAndTradeRepository(db, ledgerDeny, advDeny, commDeny, seqRepo, denyGuard)
        val invGovDeny = InventoryAndGovernanceRepository(db, ledgerDeny, seqRepo, denyGuard)
        val partyStmtDeny = PartyStatementRepository(db, denyGuard)
        val hrDeny = HrAndGovernanceRepository(db, ledgerDeny, advDeny, posDeny, invGovDeny, denyGuard)
        val provDeny = CompanyProvisioningRepository(db, denyGuard)
        val branchDeny = BranchAndRecurringRepository(db, commDeny, denyGuard)
        val rentalDeny = RentalLeaseRepository(db, ledgerDeny, provDeny, denyGuard)
        val importDeny = ImportStagingRepository(db, denyGuard)
        val attachDeny = DocumentAttachmentRepository(db, denyGuard)
        val outboxDeny = SyncOutboxRepository(db, denyGuard) { error("Firestore must stay disabled") }

        suspend fun assertBlocked(label: String, block: suspend () -> Unit) {
            try {
                block()
                fail("Expected CloudLocalWriteBlockedException for $label")
            } catch (ex: CloudLocalWriteBlockedException) {
                assertEquals(CloudLocalWriteBlockedException.CODE, ex.code)
            }
        }

        // 1. Repositories fail closed before any Room mutation
        assertBlocked("LedgerRepository.createAccount") {
            ledgerDeny.createAccount(
                companyId = cid,
                code = "9991",
                nameAr = "حساب مرفوض",
                nameEn = "Blocked Account",
                accountType = AccountType.ASSET,
                normalBalance = NormalBalance.DEBIT,
                currencyCode = "SAR",
                actorUserId = ownerId
            )
        }
        assertBlocked("LedgerRepository.postJournalEntry") {
            ledgerDeny.postJournalEntry(
                PostJournalEntryCommand(
                    companyId = cid,
                    fiscalPeriodId = periodId,
                    entryDate = activeDate,
                    description = "Blocked cloud local journal",
                    idempotencyKey = "blocked-je-1",
                    actorUserId = ownerId,
                    lines = listOf(
                        PostingDraftLine(cashAccountId, "SAR", 1000L, "1.000000"),
                        PostingDraftLine(revenueAccountId, "SAR", -1000L, "1.000000")
                    )
                )
            )
        }
        assertBlocked("AdvancedAccountingRepository.saveJournalDraft") {
            advDeny.saveJournalDraft(
                SaveJournalDraftCommand(
                    companyId = cid,
                    fiscalPeriodId = periodId,
                    draftDate = activeDate,
                    description = "Blocked draft",
                    actorUserId = ownerId,
                    lines = listOf(
                        PostingDraftLine(cashAccountId, "SAR", 500L, "1.000000"),
                        PostingDraftLine(revenueAccountId, "SAR", -500L, "1.000000")
                    )
                )
            )
        }
        assertBlocked("CommercialRepository.createParty") {
            commDeny.createParty(
                companyId = cid,
                partyType = PartyType.CUSTOMER,
                code = "BLK-C1",
                nameAr = "عميل مرفوض",
                nameEn = "Blocked Customer",
                taxNumber = "",
                phone = "",
                email = "",
                address = "",
                currencyCode = "SAR",
                creditLimitMinor = 0L,
                ledgerAccountId = arAccountId,
                actorUserId = ownerId
            )
        }
        assertBlocked("CommercialRepository.saveInvoiceDraft") {
            commDeny.saveInvoiceDraft(
                SaveInvoiceDraftCommand(
                    companyId = cid,
                    invoiceType = InvoiceType.SALES,
                    partyId = "nonexistent-party",
                    fiscalPeriodId = periodId,
                    issueDate = activeDate,
                    dueDate = activeDate,
                    currencyCode = "SAR",
                    exchangeRate = "1.000000",
                    paymentMethod = PaymentMethod.CASH,
                    actorUserId = ownerId,
                    lines = listOf(
                        InvoiceLineCommand(null, null, "Blocked Item", 1_000L, 1000L)
                    )
                )
            )
        }
        assertBlocked("CompanyProvisioningRepository.createBlankCompany") {
            provDeny.createBlankCompany(
                CreateBlankCompanyCommand(
                    ownerFullName = "Blocked",
                    ownerPin = "1234",
                    legalNameAr = "منشأة مرفوضة",
                    legalNameEn = "Blocked Company",
                    countryCode = "SA",
                    baseCurrencyCode = "SAR",
                    baseCurrencyNameAr = "ريال",
                    baseCurrencyNameEn = "SAR",
                    baseCurrencySymbol = "SAR",
                    minorUnitScale = 2,
                    businessSize = BusinessSizeProfile.SOLO
                )
            )
        }
        assertBlocked("PosAndTradeRepository.openCashSession") {
            posDeny.openCashSession(cid, "treasury-1", 0L, ownerId)
        }
        assertBlocked("InventoryAndGovernanceRepository.addItemBarcode") {
            invGovDeny.addItemBarcode(cid, "item-1", "1234567890", 100L, "وحدة", false, ownerId)
        }
        assertBlocked("PartyStatementRepository.updatePartyGovernance") {
            partyStmtDeny.updatePartyGovernance(cid, "party-1", "retail", 0L, false, ownerId)
        }
        assertBlocked("HrAndGovernanceRepository.createEmployee") {
            hrDeny.createEmployee(cid, "EMP-9", "موظف", "Emp", "IT", "Dev", "", "SAR", 10000L, 0L, 0L, activeDate, ownerId)
        }
        assertBlocked("BranchAndRecurringRepository.createBranch") {
            branchDeny.createBranch(cid, "BR-9", "فرع", "Branch", "Riyadh", "", "Owner", ownerId)
        }
        assertBlocked("RentalLeaseRepository.createRentalAsset") {
            rentalDeny.createRentalAsset(
                CreateRentalAssetCommand(
                    companyId = cid,
                    branchId = null,
                    fiscalPeriodId = periodId,
                    assetType = "vehicle",
                    nameAr = "أصل",
                    nameEn = "Asset",
                    uniqueIdentifier = "AST-9",
                    currencyCode = "SAR",
                    purchaseCostMinor = 1000L,
                    capitalizeInLedger = false,
                    fundingLedgerAccountId = null,
                    actorUserId = ownerId
                )
            )
        }
        assertBlocked("ImportStagingRepository.commitItemsImport") {
            importDeny.commitItemsImport(cid, emptyList(), false, "SAR", ownerId)
        }
        assertBlocked("DocumentAttachmentRepository.deleteAttachment") {
            attachDeny.deleteAttachment(context, cid, "att-1", ownerId)
        }
        assertBlocked("SyncOutboxRepository.enqueueMutation") {
            outboxDeny.enqueueMutation(cid, "voucher", "v-1", "V-1", "idem-1", "hash-1")
        }
        assertBlocked("DocumentSequenceRepository.nextDocumentNumber") {
            seqRepo.nextDocumentNumber(cid, null, "INV", activeDate)
        }
        assertBlocked("DocumentSequenceRepository.logNearDuplicateOverride") {
            seqRepo.logNearDuplicateOverride(cid, ownerId, "invoices", "inv-blocked", "INV-BLK-1", "Blocked override")
        }

        // 2. Local ViewModels blocked in CLOUD mode: ZERO Room writes & ZERO onSuccess invocations
        val testDispatcher = UnconfinedTestDispatcher()
        Dispatchers.setMain(testDispatcher)
        try {
            val prefs = MizanPreferences(context)
            prefs.setActiveCompany(cid)
            prefs.setActiveUser(ownerId)

            val demoSeederDeny = MizanDemoSeeder(db, ledgerDeny, advDeny, commDeny, posDeny, hrDeny)
            val erpVm = MizanErpViewModel(
                database = db,
                preferences = prefs,
                ledgerRepository = ledgerDeny,
                advancedAccountingRepository = advDeny,
                commercialRepository = commDeny,
                posAndTradeRepository = posDeny,
                hrAndGovernanceRepository = hrDeny,
                provisioningRepository = provDeny,
                branchAndRecurringRepository = branchDeny,
                demoSeeder = demoSeederDeny,
                localWriteGuard = denyGuard
            )
            var erpOnSuccessCalled = false
            erpVm.createAccount(
                code = "9992",
                nameAr = "حساب مرفوض عبر ViewModel",
                nameEn = "Blocked VM Account",
                type = AccountType.ASSET,
                normalBalance = NormalBalance.DEBIT,
                currencyCode = "SAR",
                onSuccess = { erpOnSuccessCalled = true }
            )
            assertFalse("MizanErpViewModel must NOT invoke onSuccess when CLOUD guard blocks", erpOnSuccessCalled)

            val invoiceVm = InvoiceEditorViewModel(db, commDeny, seqRepo, invGovDeny, denyGuard)
            var invoiceOnSuccessCalled = false
            invoiceVm.saveDraft(
                SaveInvoiceDraftCommand(
                    companyId = cid,
                    invoiceType = InvoiceType.SALES,
                    partyId = "nonexistent-party",
                    fiscalPeriodId = periodId,
                    issueDate = activeDate,
                    dueDate = activeDate,
                    currencyCode = "SAR",
                    exchangeRate = "1.000000",
                    paymentMethod = PaymentMethod.CASH,
                    actorUserId = ownerId,
                    lines = listOf(InvoiceLineCommand(null, null, "Item", 1_000L, 1000L))
                ),
                onSuccess = { invoiceOnSuccessCalled = true }
            )
            assertFalse("InvoiceEditorViewModel must NOT invoke onSuccess when CLOUD guard blocks", invoiceOnSuccessCalled)
            assertTrue(invoiceVm.uiState.value.errorMessage?.contains("PostgreSQL") == true)

            val wizardVm = OnboardingWizardViewModel(provDeny, demoSeederDeny, prefs, db, denyGuard)
            var wizardCreatedCalled = false
            wizardVm.updateOwnerName("Owner")
            wizardVm.updateLegalNameAr("شركة اختبار")
            wizardVm.updateCustomCurrency("SAR", 2)
            wizardVm.submitBlankCompany(
                targetLaunchMode = AppLaunchMode.CLOUD,
                requirePin = false,
                onCreated = { wizardCreatedCalled = true }
            )
            assertFalse("OnboardingWizardViewModel must reject CLOUD blank Room company creation", wizardCreatedCalled)
            assertTrue(wizardVm.wizardState.value.errorMessage?.isNotBlank() == true)

            var demoReadyCalled = false
            wizardVm.startIsolatedDemoMode { demoReadyCalled = true }
            assertFalse("startIsolatedDemoMode must NOT succeed when CLOUD guard blocks", demoReadyCalled)
            assertTrue(wizardVm.wizardState.value.errorMessage?.isNotBlank() == true)
        } finally {
            Dispatchers.resetMain()
        }

        // 3. Zero Room mutations across the entire database
        assertEquals(beforeCompaniesCount, db.ledgerDao().countCompanies())
        assertEquals(beforeAccountsCount, db.ledgerDao().getAccounts(cid).size)
        assertEquals(beforeJournalsCount, db.ledgerDao().getJournalEntries(cid).size)
        assertEquals(beforePostingsCount, db.ledgerDao().countPostingsForCompany(cid))
        assertEquals(beforePartiesCount, db.commercialDao().observeParties(cid).first().size)
        assertEquals(beforeInvoicesCount, db.commercialDao().observeInvoices(cid).first().size)
        assertEquals(beforeAuditCount, db.ledgerDao().observeAuditLogs(cid).first().size)
        assertEquals(beforeDocCounter, db.commercialV6Dao().getDocumentCounter(cid, "MAIN", "INV", activeDate.take(4)))
    }

    @Test
    fun localAndDemoModes_remainFullyOperationalWithoutCloudBlocking() = runBlocking {
        val cid = seededCompany.company.id
        val ownerId = seededCompany.ownerUser.id

        val allowGuard = CloudLocalWriteGuard.ALLOW_LOCAL
        val ledgerAllow = LedgerRepository(db, allowGuard)
        val seqRepo = DocumentSequenceRepository(db) { "D99" }
        val commAllow = CommercialRepository(db, ledgerAllow, seqRepo, allowGuard)
        val advAllow = AdvancedAccountingRepository(db, ledgerAllow, allowGuard)
        val posAllow = PosAndTradeRepository(db, ledgerAllow, advAllow, commAllow, seqRepo, allowGuard)
        val invGovAllow = InventoryAndGovernanceRepository(db, ledgerAllow, seqRepo, allowGuard)
        val hrAllow = HrAndGovernanceRepository(db, ledgerAllow, advAllow, posAllow, invGovAllow, allowGuard)

        // LOCAL mode journal posting succeeds
        val posted = ledgerAllow.postJournalEntry(
            PostJournalEntryCommand(
                companyId = cid,
                fiscalPeriodId = periodId,
                entryDate = activeDate,
                description = "Valid Local Sale",
                idempotencyKey = "local-je-ok-1",
                actorUserId = ownerId,
                lines = listOf(
                    PostingDraftLine(cashAccountId, "SAR", 25_000L, "1.000000"),
                    PostingDraftLine(revenueAccountId, "SAR", -25_000L, "1.000000")
                )
            )
        )
        assertTrue(posted.entry.id.isNotBlank())
        assertTrue(posted.entry.entryNumber > 0L)
        assertTrue(posted.entry.postedTxid > 0L)
        assertFalse(posted.replayed)
        assertEquals(2, posted.postings.size)
        assertEquals(0L, posted.postings.sumOf { it.baseAmountMinor })

        // LOCAL customer & invoice draft succeed
        val customer = commAllow.createParty(
            companyId = cid,
            partyType = PartyType.CUSTOMER,
            code = "LOC-CUST-1",
            nameAr = "عميل محلي",
            nameEn = "Local Customer",
            taxNumber = "",
            phone = "",
            email = "",
            address = "",
            currencyCode = "SAR",
            creditLimitMinor = 100_000L,
            ledgerAccountId = arAccountId,
            actorUserId = ownerId
        )
        val draft = commAllow.saveInvoiceDraft(
            SaveInvoiceDraftCommand(
                companyId = cid,
                invoiceType = InvoiceType.SALES,
                partyId = customer.id,
                fiscalPeriodId = periodId,
                issueDate = activeDate,
                dueDate = activeDate,
                currencyCode = "SAR",
                exchangeRate = "1.000000",
                paymentMethod = PaymentMethod.CASH,
                actorUserId = ownerId,
                lines = listOf(InvoiceLineCommand(null, null, "Local Service", 1_000L, 10_000L))
            )
        )
        assertEquals("draft", draft.status)

        // DEMO mode seeder succeeds cleanly in Room
        val demoSeeder = MizanDemoSeeder(db, ledgerAllow, advAllow, commAllow, posAllow, hrAllow)
        val demoCompanyId = demoSeeder.ensureDemoSeeded()
        val demoCompany = db.ledgerDao().getCompanyById(demoCompanyId)
        assertTrue(demoCompany != null && demoCompany.isDemo)
        assertTrue(db.ledgerDao().getJournalEntries(demoCompanyId).isNotEmpty())
    }

    @Test
    fun mizanPreferences_enforcesCloudSessionFailClosedRulesAndPreservesRoom() = runBlocking {
        val prefs = MizanPreferences(context)
        val liveGuard = CloudLocalWriteGuard.fromPreferences(prefs)
        val cid = seededCompany.company.id
        val companiesBefore = db.ledgerDao().countCompanies()

        // 1. Blank cloud context -> setLaunchMode(CLOUD) MUST fail closed
        try {
            prefs.setLaunchMode(AppLaunchMode.CLOUD)
            fail("Expected IllegalStateException when activating CLOUD mode without ActiveCloudEntityState")
        } catch (ex: IllegalStateException) {
            assertTrue(ex.message?.contains("CLOUD_CONTEXT_REQUIRED") == true)
        }
        assertFalse(liveGuard.isCloudModeActive())

        // 2. Partial cloud entity -> setCloudSession MUST fail closed
        try {
            prefs.setCloudSession(
                ActiveCloudEntityState(
                    workspaceId = "ws-only",
                    accountingEntityId = "",
                    ownerUid = "uid-1"
                )
            )
            fail("Expected IllegalArgumentException on blank accountingEntityId")
        } catch (ex: IllegalArgumentException) {
            assertTrue(ex.message?.contains("CLOUD_CONTEXT_REQUIRED") == true)
        }

        // 3. Valid session activates CLOUD mode and turns liveGuard on
        val validEntity = ActiveCloudEntityState(
            workspaceId = "ws-cloud-111",
            accountingEntityId = "ae-cloud-222",
            entityName = "Mizan Cloud Entity",
            baseCurrencyCode = "SAR",
            entityProfileMode = "SMALL_BUSINESS",
            roleCode = "owner",
            ownerUid = "firebase-uid-owner-1"
        )
        prefs.setCloudSession(validEntity)
        val activeState = prefs.preferencesFlow.first()
        assertEquals(AppLaunchMode.CLOUD, activeState.launchMode)
        assertEquals("ws-cloud-111", activeState.activeCloudEntity.workspaceId)
        assertEquals("ae-cloud-222", activeState.activeCloudEntity.accountingEntityId)
        assertEquals("firebase-uid-owner-1", activeState.activeCloudEntity.ownerUid)
        assertTrue(activeState.activeCloudEntity.isValid)
        assertTrue(liveGuard.isCloudModeActive())

        // 4. clearCloudSession wipes cloud context & exits CLOUD mode without deleting Room records
        prefs.clearCloudSession(AppLaunchMode.UNCONFIGURED)
        val clearedState = prefs.preferencesFlow.first()
        assertEquals(AppLaunchMode.UNCONFIGURED, clearedState.launchMode)
        assertFalse(clearedState.activeCloudEntity.isValid)
        assertEquals("", clearedState.activeCloudEntity.accountingEntityId)
        assertFalse(liveGuard.isCloudModeActive())
        assertEquals(companiesBefore, db.ledgerDao().countCompanies())
        assertTrue(db.ledgerDao().getCompanyById(cid) != null)
    }

    @Test
    fun cloudViewModels_operateWithNullableCompany_separateWorkspaceFromEntityId_andFailClosedWhenInvalid() = runBlocking {
        val workspaceOnlyId = "ws-strictly-workspace-9999"
        val accountingEntityOnlyId = "ae-strictly-entity-7777"
        val validCloudEntity = ActiveCloudEntityState(
            workspaceId = workspaceOnlyId,
            accountingEntityId = accountingEntityOnlyId,
            entityName = "Unified Cloud Co",
            baseCurrencyCode = "YER",
            entityProfileMode = "ENTERPRISE",
            roleCode = "owner",
            ownerUid = "uid-owner-77"
        )

        val capturedUrls = mutableListOf<RestHttpRequest>()
        val client = MizanBackendRestClient(
            baseUrlProvider = { "https://api.mizan.test" },
            bearerTokenProvider = { "firebase-id-token-batch-a-test-0001" },
            transport = { req ->
                capturedUrls += req
                when {
                    req.url.endsWith("/context") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"$accountingEntityOnlyId","accounting_entity_name":"Unified Cloud Co","workspace_id":"$workspaceOnlyId","country_code":"YE","base_currency":{"code":"YER","name":"Yemeni Rial","minor_unit_scale":2},"currencies":[{"code":"YER","name":"Yemeni Rial","minor_unit_scale":2,"is_base":true}],"fiscal_periods":[{"id":"per-1","period_code":"2026-05","start_date":"2026-05-01","end_date":"2026-05-31","status":"open"}],"actor":{"role_code":"owner","permissions":["customer.create","supplier.create","treasury_account.create"]}}}"""
                    )
                    req.method == "GET" && req.url.contains("/reconciliation/subledger-to-gl") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"$accountingEntityOnlyId","overall_status":"RECONCILED","rows":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/suppliers") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"suppliers":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/goods-receipts") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"goods_receipts":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/supplier-invoices") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"supplier_invoices":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/purchase-returns") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"purchase_returns":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/supplier-debit-notes") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"supplier_debit_notes":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/payments") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"payments":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/payable-allocations") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"payable_allocations":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/payables") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"total_open_payable_minor":"0"}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/transfers") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"transfers":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/counts") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"counts":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/stock") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/valuation") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"cost_visible":true,"total_valuation_minor":"0","layers":[],"reconciliation":{"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true}}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/matching-tolerances") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/reports/fixed-assets-reconciliation") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"subledger_net_book_minor":"0","gl_net_book_minor":"0","variance_minor":"0","reconciled":true}}"""
                    )
                    req.method == "GET" -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                    else -> RestHttpResponse(
                        201,
                        """{"ok":true,"resource_id":"res-1","operation_state":"CLOUD_POSTED","data":{"id":"res-1","document_number":"DOC-1","replayed":false}}"""
                    )
                }
            }
        )

        val o2cVm = O2cCloudViewModel(client)
        val p2pVm = P2pInventoryCloudViewModel(client)
        val b3Vm = Batch3CloudViewModel(client)

        // 1. CLOUD mode with invalid/blank ActiveCloudEntityState MUST fail closed with ZERO HTTP calls
        val invalidEntity = ActiveCloudEntityState(workspaceId = workspaceOnlyId, accountingEntityId = "", ownerUid = "uid-owner-77")
        val o2cInvalid = o2cVm.loadEntityContextAndSummary(
            company = null,
            accountingEntityId = "",
            uid = "uid-owner-77",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = invalidEntity
        )
        assertTrue(o2cInvalid.isFailure)
        assertEquals(0, capturedUrls.size)

        val p2pInvalid = p2pVm.loadWorkspace(
            company = null,
            accountingEntityId = "",
            uid = "uid-owner-77",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = invalidEntity
        )
        assertTrue(p2pInvalid.isFailure)
        assertEquals(0, capturedUrls.size)

        val b3Invalid = b3Vm.loadWorkspace(
            company = null,
            accountingEntityId = "",
            uid = "uid-owner-77",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = invalidEntity
        )
        assertTrue(b3Invalid.isFailure)
        assertEquals(0, capturedUrls.size)

        // 2. CLOUD mode with company == null & valid ActiveCloudEntityState works and hits accountingEntityOnlyId (NEVER workspaceOnlyId)
        val o2cOk = o2cVm.loadEntityContextAndSummary(
            company = null,
            accountingEntityId = "",
            uid = "uid-owner-77",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = validCloudEntity
        )
        assertTrue("O2C should succeed when company == null in CLOUD mode", o2cOk.isSuccess)
        assertEquals(accountingEntityOnlyId, o2cVm.uiState.value.activeEntityId)
        assertEquals("YER", o2cVm.uiState.value.entityContext?.baseCurrency?.code)

        assertTrue(
            o2cVm.createCustomerOnline(
                company = null,
                accountingEntityId = accountingEntityOnlyId,
                payload = RestCreateCustomerPayload(code = "C-1", display_name = "Cloud Customer"),
                launchMode = AppLaunchMode.CLOUD,
                activeCloudEntity = validCloudEntity
            ).isSuccess
        )

        val p2pOk = p2pVm.loadWorkspace(
            company = null,
            accountingEntityId = "",
            uid = "uid-owner-77",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = validCloudEntity
        )
        assertTrue(
            "P2P should succeed when company == null in CLOUD mode: ${p2pOk.exceptionOrNull()?.message}",
            p2pOk.isSuccess
        )
        assertEquals(accountingEntityOnlyId, p2pVm.uiState.value.activeEntityId)
        assertTrue(
            p2pVm.createSupplierOnline(
                company = null,
                accountingEntityId = accountingEntityOnlyId,
                payload = RestCreateSupplierPayload(code = "SUP-1", display_name = "Cloud Supplier")
            ).isSuccess
        )

        val b3Ok = b3Vm.loadWorkspace(
            company = null,
            accountingEntityId = "",
            uid = "uid-owner-77",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = validCloudEntity
        )
        assertTrue("Batch3 should succeed when company == null in CLOUD mode", b3Ok.isSuccess)
        assertEquals(accountingEntityOnlyId, b3Vm.uiState.value.activeEntityId)
        assertTrue(
            b3Vm.createCashAccountOnline(
                company = null,
                accountingEntityId = accountingEntityOnlyId,
                payload = RestCreateCashAccountPayload("CSH-1", "Main Box", "acc-cash", "YER", opening_balance_minor = "0")
            ).isSuccess
        )

        assertTrue(capturedUrls.isNotEmpty())
        for (req in capturedUrls) {
            assertTrue("Expected /entities/$accountingEntityOnlyId in ${req.url}", req.url.contains("/entities/$accountingEntityOnlyId"))
            assertFalse("workspaceId must NEVER be substituted for accountingEntityId: ${req.url}", req.url.contains(workspaceOnlyId))
        }

        // 3. Entity switch / sign-out wipes in-memory state cleanly
        o2cVm.clearOnEntitySwitchOrSignOut()
        p2pVm.clearOnEntitySwitchOrSignOut()
        b3Vm.clearOnEntitySwitchOrSignOut()
        assertNull(o2cVm.uiState.value.activeEntityId)
        assertNull(o2cVm.uiState.value.entityContext)
        assertNull(p2pVm.uiState.value.activeEntityId)
        assertNull(p2pVm.uiState.value.entityContext)
        assertNull(b3Vm.uiState.value.activeEntityId)
        assertNull(b3Vm.uiState.value.entityContext)

        // 4. resolveCloudMode respects UNCONFIGURED/LOCAL isolation
        val standalone = seededCompany.company
        assertEquals(
            com.example.data.cloud.AndroidExecutionMode.STANDALONE_LOCAL,
            MizanBackendRestClient.resolveCloudMode(standalone, AppLaunchMode.LOCAL, validCloudEntity)
        )
        try {
            MizanBackendRestClient.resolveCloudMode(null, AppLaunchMode.CLOUD, null)
            fail("Expected MizanBackendClientException when ActiveCloudEntityState is missing in CLOUD mode")
        } catch (ex: MizanBackendClientException) {
            assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", ex.code)
        }
    }

    @Test
    fun accountBackupViewModel_blocksRestoreInCloudModeAndAllowsLocalRestore() = runBlocking {
        val testDispatcher = UnconfinedTestDispatcher()
        Dispatchers.setMain(testDispatcher)
        val backupFile = File(context.cacheDir, "batch_a_restore_test.mizanbak")
        try {
            val prefs = MizanPreferences(context)
            val provAllow = CompanyProvisioningRepository(db, CloudLocalWriteGuard.ALLOW_LOCAL)

            // 1. CLOUD mode: restoreAndLoginFromUri fails closed IMMEDIATELY with CLOUD_LOCAL_WRITE_BLOCKED
            var dbCalls = 0
            val denyBackupVm = AccountBackupViewModel(
                dbProvider = {
                    dbCalls += 1
                    db
                },
                provisioningRepoProvider = { provAllow },
                preferences = prefs,
                localWriteGuard = CloudLocalWriteGuard.DENY_CLOUD
            )
            // AccountBackupViewModel observes localAccount once during construction.
            val dbCallsBeforeRestore = dbCalls
            var cloudRestoreCallbackCalled = false
            denyBackupVm.restoreAndLoginFromUri(
                context = context,
                sourceUri = Uri.parse("content://mizan.blocked.test/never-opened.mizanbak"),
                usernameOrPhone = null,
                passphrase = "TestBackupPass#2026",
                onRestored = { cloudRestoreCallbackCalled = true }
            )
            assertFalse("onRestored MUST NOT fire in CLOUD mode", cloudRestoreCallbackCalled)
            assertFalse("isBusy must stay false when blocked synchronously", denyBackupVm.uiState.value.isBusy)
            assertEquals(CloudLocalWriteBlockedException.CODE, denyBackupVm.uiState.value.errorCode)
            assertEquals("dbProvider must NOT be accessed by blocked restore", dbCallsBeforeRestore, dbCalls)

            // 2. STANDALONE_LOCAL mode: isolate MizanDatabase singleton from prior Robolectric tests
            MizanDatabase.closeAndResetForRestore()
            val fileDb = MizanDatabase.getInstance(context)
            val fileProv = CompanyProvisioningRepository(fileDb, CloudLocalWriteGuard.ALLOW_LOCAL)
            val fileCompany = withContext(Dispatchers.IO) {
                fileProv.createBlankCompany(
                    CreateBlankCompanyCommand(
                        ownerFullName = "Backup Owner",
                        ownerPin = "4321",
                        legalNameAr = "شركة استعادة محلية",
                        legalNameEn = "Local Restore Co",
                        countryCode = "SA",
                        baseCurrencyCode = "SAR",
                        baseCurrencyNameAr = "ريال سعودي",
                        baseCurrencyNameEn = "Saudi Riyal",
                        baseCurrencySymbol = "ر.س",
                        minorUnitScale = 2,
                        businessSize = BusinessSizeProfile.SOLO,
                        devicePrefix = "D88"
                    )
                )
            }
            assertTrue(
                "Local Room DB file (${MizanDatabase.DB_NAME}) must exist before export",
                context.getDatabasePath(MizanDatabase.DB_NAME).exists()
            )
            prefs.setActiveCompany(fileCompany.company.id)
            prefs.setActiveUser(fileCompany.ownerUser.id)
            prefs.setLaunchMode(AppLaunchMode.LOCAL)

            val backupUri = Uri.fromFile(backupFile)
            PortableBackupManager.exportFullBackupToUri(
                context = context,
                db = fileDb,
                preferences = prefs,
                targetUri = backupUri,
                passphrase = "TestBackupPass#2026",
                targetLabel = "device",
                actorUserId = fileCompany.ownerUser.id
            )
            assertTrue("Encrypted backup file must exist", backupFile.exists() && backupFile.length() > 0L)

            val allowBackupVm = AccountBackupViewModel(
                dbProvider = { MizanDatabase.getInstance(context) },
                provisioningRepoProvider = { fileProv },
                preferences = prefs,
                localWriteGuard = CloudLocalWriteGuard.ALLOW_LOCAL
            )
            var localRestoreCallbackCalled = false
            allowBackupVm.restoreAndLoginFromUri(
                context = context,
                sourceUri = backupUri,
                usernameOrPhone = null,
                passphrase = "TestBackupPass#2026",
                onRestored = { localRestoreCallbackCalled = true }
            )
            withTimeout(15_000L) {
                while (allowBackupVm.uiState.value.isBusy) {
                    delay(25L)
                }
            }
            assertNull("Expected no errorCode on valid LOCAL restore", allowBackupVm.uiState.value.errorCode)
            assertNull("Expected no errorMessage on valid LOCAL restore: ${allowBackupVm.uiState.value.errorMessage}", allowBackupVm.uiState.value.errorMessage)
            assertTrue("Expected onRestored callback in STANDALONE_LOCAL mode", localRestoreCallbackCalled)
            assertEquals(AppLaunchMode.LOCAL, prefs.preferencesFlow.first().launchMode)
        } finally {
            MizanDatabase.closeAndResetForRestore()
            backupFile.delete()
            Dispatchers.resetMain()
        }
    }

    @Test
    fun legacyFirestoreViewModels_stayDisabledByDefaultAndNeverStartListeners() = runBlocking {
        val testDispatcher = UnconfinedTestDispatcher()
        Dispatchers.setMain(testDispatcher)
        try {
            val prefs = MizanPreferences(context)
            prefs.setLaunchMode(AppLaunchMode.LOCAL)
            val cid = seededCompany.company.id

            val cloudSyncVm = CloudAuthSyncViewModel(
                cloudSyncRepo = null,
                localDb = db,
                preferences = prefs,
                enableLegacyFirestoreListener = false
            )
            val teamInvitesVm = TeamInvitesViewModel(
                cloudSyncRepo = null,
                localDb = db,
                preferences = prefs,
                enableLegacyFirestoreListener = false
            )

            assertNull(cloudSyncVm.currentUser.value)
            assertTrue(cloudSyncVm.cloudWorkspaces.value.isEmpty())
            assertFalse(cloudSyncVm.status.value.isSignedIn)
            assertTrue(teamInvitesVm.cloudMembers.value.isEmpty())

            var syncDoneCalled = false
            cloudSyncVm.syncActiveCompanyToCloud(cid) { syncDoneCalled = true }
            withTimeout(2_000L) {
                while (cloudSyncVm.status.value.isSyncing) {
                    delay(15L)
                }
            }
            assertFalse(syncDoneCalled)
            assertFalse(cloudSyncVm.status.value.isSyncing)
            assertTrue(cloudSyncVm.status.value.errorMessage?.contains("Firestore") == true)

            var restoredCalled = false
            var noWorkspaceCalled = false
            cloudSyncVm.tryAutoRestoreCloudWorkspaceOnSignIn(
                onRestored = { restoredCalled = true },
                onNoWorkspaceFound = { noWorkspaceCalled = true }
            )
            withTimeout(2_000L) {
                while (cloudSyncVm.status.value.isSyncing) {
                    delay(15L)
                }
            }
            assertFalse(restoredCalled)
            assertTrue(noWorkspaceCalled)
            assertEquals(AppLaunchMode.LOCAL, prefs.preferencesFlow.first().launchMode)

            teamInvitesVm.bindCompany(cid, "ws-ignored")
            teamInvitesVm.generateInvite(cid, "موظف اختبار", "accountant", null)
            withTimeout(2_000L) {
                while (teamInvitesVm.uiState.value.isBusy) {
                    delay(15L)
                }
            }
            assertFalse(teamInvitesVm.uiState.value.isBusy)
            assertTrue(teamInvitesVm.uiState.value.errorMessage?.contains("Firestore") == true)

            var joinedCalled = false
            teamInvitesVm.joinWithInviteCode("123456") { joinedCalled = true }
            withTimeout(2_000L) {
                while (teamInvitesVm.uiState.value.isBusy) {
                    delay(15L)
                }
            }
            assertFalse(joinedCalled)
            assertEquals(AppLaunchMode.LOCAL, prefs.preferencesFlow.first().launchMode)
            assertTrue(teamInvitesVm.cloudMembers.value.isEmpty())
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun roomSchemaV8_remainsBitForBitFrozen() {
        val candidates = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        )
        val schemaFile = candidates.firstOrNull { it.exists() }
        assertTrue("Room v8 schema 8.json must exist", schemaFile != null)
        val digest = MessageDigest.getInstance("SHA-256").digest(schemaFile!!.readBytes())
        val hex = digest.joinToString("") { "%02x".format(it) }
        assertEquals(
            "Room v8 schema MUST remain frozen!",
            "c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d",
            hex
        )
    }
}
