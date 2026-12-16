/** Timed by when the kiosk received it, so a kiosk clock off from the server's changes nothing. */
export type Received<T> = T & { receivedAt: number }
