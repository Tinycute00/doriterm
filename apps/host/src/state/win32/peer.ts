import { dlopen, ptr } from "bun:ffi";
import { currentUserSid, processUserSid } from "./native.ts";

/** `_WSAIOR(IOC_VENDOR, 256)`: the pid of the process at the other end of an AF_UNIX socket (afunix.h). */
const SIO_AF_UNIX_GETPEERPID = 0x5800_0100;

/**
 * Who is at the other end of a `host.sock` connection on Windows (#4079): the peer's pid from Winsock, then that
 * process's user SID from its token, compared with the host's own SID.
 */
export function windowsPeerUser(): { readonly peerUser: (socket: number) => string; readonly ownUser: string } {
  const { symbols } = dlopen("ws2_32.dll", {
    WSAIoctl: { args: ["u64", "u32", "ptr", "u32", "ptr", "u32", "ptr", "ptr", "ptr"], returns: "i32" },
    WSAGetLastError: { args: [], returns: "i32" },
  });
  const peerPid = (socket: number): number => {
    const pid = new Uint32Array(1);
    const returned = new Uint32Array(1);
    const status = symbols.WSAIoctl(
      BigInt(socket),
      SIO_AF_UNIX_GETPEERPID,
      null,
      0,
      ptr(pid),
      pid.byteLength,
      ptr(returned),
      null,
      null,
    );
    if (status !== 0) throw new Error(`WSAIoctl(SIO_AF_UNIX_GETPEERPID) failed with ${symbols.WSAGetLastError()}`);
    const value = pid[0];
    if (value === undefined || value === 0) throw new Error("WSAIoctl returned no peer pid");
    return value;
  };
  return { peerUser: (socket) => processUserSid(peerPid(socket)), ownUser: currentUserSid() };
}
