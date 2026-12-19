// Migrated operations. The legacy table still lists every name. invoke() runs these first.
import { approveMediaCrop } from './media/approve_media_crop'
import { deleteMedia } from './media/delete_media'
import { importKitMedia } from './media/import_kit_media'
import { importMedia } from './media/import_media'
import { setAltText } from './media/set_alt_text'
import { setMediaFocalPoint } from './media/set_media_focal_point'
import { suggestMediaAlt } from './media/suggest_media_alt'
import { suggestMediaAltBatch } from './media/suggest_media_alt_batch'
import { uploadMedia } from './media/upload_media'
import { applyPageOps } from './pages/apply_page_ops'
import { listPageOps } from './pages/list_page_ops'
import { cancelPageSchedule, listPageSchedulesOp, schedulePagePublish, schedulePageUnpublish } from './pages/page_schedules'
import { undoPageOp } from './pages/undo_page_op'
import { editBrand } from './brand/edit_brand'
import { replaceBrand } from './brand/replace_brand'
import { applyKitLook } from './kits/apply_kit_look'
import { checkPluginEndpoint } from './plugins/check_plugin_endpoint'
import { editSitePart } from './site-parts/edit_site_part'
import { rebuildSite } from './sites/rebuild_site'
import { setAppConnections } from './agents/set_app_connections'
import { listInstallSitesOp } from './install/list_install_sites'
import { setSiteStatus } from './install/set_site_status'
import { getSystemStatus } from './install/get_install_status'
import { getInstallMailOp } from './install/get_install_mail'
import { updateInstallMailOp } from './install/update_install_mail'
import { sendInstallMailTestOp } from './install/send_install_mail_test'
import { startInstallMailConnectOp } from './install/start_install_mail_connect'
import { finishInstallMailConnectOp } from './install/finish_install_mail_connect'
import { getPersonOp } from './people/get_person'
import { listPeopleOp } from './people/list_people'
import { updateMembershipOp } from './people/update_membership'
import { deactivateAccountOp } from './people/deactivate_account'
import { reactivateAccountOp } from './people/reactivate_account'
import { listAllTokensOp } from './people/list_all_tokens'
import { resetUserTotpOp } from './people/reset_user_totp'
import type { DefinedOperation } from './define'

export const definedOperations = [editSitePart, editBrand, replaceBrand, applyKitLook, setAltText, setMediaFocalPoint, approveMediaCrop, deleteMedia, importKitMedia, uploadMedia, importMedia, suggestMediaAlt, suggestMediaAltBatch, listPageOps, applyPageOps, undoPageOp, schedulePagePublish, schedulePageUnpublish, cancelPageSchedule, listPageSchedulesOp, rebuildSite, setAppConnections, listInstallSitesOp, setSiteStatus, getSystemStatus, getInstallMailOp, updateInstallMailOp, sendInstallMailTestOp, startInstallMailConnectOp, finishInstallMailConnectOp, listPeopleOp, getPersonOp, updateMembershipOp, deactivateAccountOp, reactivateAccountOp, listAllTokensOp, resetUserTotpOp, checkPluginEndpoint]

const byName = new Map<string, DefinedOperation<unknown>>(definedOperations.map((op) => [op.name, op as DefinedOperation<unknown>]))

export function definedOperation(name: string): DefinedOperation<unknown> | undefined {
  return byName.get(name)
}
