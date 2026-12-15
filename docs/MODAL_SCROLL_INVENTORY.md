# Modal / sheet / drawer inventory (scroll audit)

Shared primitives:

| Primitive | File | Scroll surface |
|---|---|---|
| `AppModal` | `app/components/AppModal.vue` | Sheet: `.canva-sheet-dialog` (owner) or inner `.canva-auth-body` (checkout). Centered: `.app-modal-body`. |
| `CanvaConfirmSheet` | `app/components/CanvaConfirmSheet.vue` | Sheet dialog scroll (same as owner sheets). |
| `CourtBookingConfirmSheet` | `app/components/CourtBookingConfirmSheet.vue` | Sticky header/footer; `.canva-auth-body` scrolls (phone + desktop). |
| `AuthFlowModal` | `app/components/AuthFlowModal.vue` | Centered `AppModal` → `.app-modal-body`. |
| `OwnerMoreSheet` | `app/components/OwnerMoreSheet.vue` | Owner sheet dialog scroll. |
| `OwnerAccountDrawer` | `app/components/OwnerAccountDrawer.vue` | `.canva-account-drawer` (`overflow-auto`, max-height `dvh`). |
| `AppAvatarCropSheet` | `app/components/AppAvatarCropSheet.vue` | Sheet dialog scroll. |
| `AppUploadSheets` / upload failure | `app/components/AppUploadSheets.vue` | `CanvaConfirmSheet`. |
| `AppIsoDateFilterInput` | `app/components/AppIsoDateFilterInput.vue` | Date sheet (owner finance filters). |
| `SkillAssessmentWizard` | `app/components/SkillAssessmentWizard.vue` | Centered modal. |

Regression coverage: `e2e/modal-scroll-regression.spec.ts` (helpers in `e2e/helpers/modal-scroll.ts`).