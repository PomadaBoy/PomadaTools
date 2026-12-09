// Element keys (see CONTEXT.md): how saved views and other saved data name an Element. A key is
// the File's entry in the page and the Element's own ID, "m1/<id>":
//   Revit export   its UniqueId; for an element of a linked model, "L<link instance id>/<UniqueId>"
//                  (the same link placed twice gives the same UniqueIds twice)
//   IFC            its GlobalId (kept in the element's uniqueId)
//   no ID          "id:<number>", its Revit ElementId or IFC line number
// An ID met again in the same File gets "#2", "#3"… in the order of the File's elements. A key
// stays the same when a File is replaced by a newer version of the same model.

/**
 * The keys of one File's Elements. fileKey: its entry in the page (m1, m2…); data: each
 * Element's metadata ({ id, uniqueId, linkInstanceId }), in the File's order.
 */
export function elementKeys(fileKey, data) {
  const seen = new Map();
  return data.map((d) => {
    const own = typeof d?.uniqueId === 'string' && d.uniqueId ? d.uniqueId : `id:${d?.id ?? ''}`;
    const base = `${fileKey}/${d?.linkInstanceId != null ? `L${d.linkInstanceId}/` : ''}${own}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}#${n}`;
  });
}

/** The File entry a key belongs to ("m1" for "m1/…"). */
export const fileOfKey = (key) => (typeof key === 'string' && key.includes('/') ? key.slice(0, key.indexOf('/')) : null);
