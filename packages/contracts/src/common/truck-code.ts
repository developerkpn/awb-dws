/** A prereg truck's code, printed as its QR: PR- and 8 characters without I, L, O or U. */
export const preregTruckCodeAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const preregTruckCodePattern = /^PR-[0-9A-HJKMNP-TV-Z]{8}$/

export const isPreregTruckCode = (value: string) => preregTruckCodePattern.test(value)
