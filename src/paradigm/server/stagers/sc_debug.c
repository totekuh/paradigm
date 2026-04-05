/**
 * Shellcode debug harness — loads shellcode, runs it, catches crashes.
 * Reports crash offset relative to shellcode base.
 *
 * Compile: x86_64-w64-mingw32-gcc -O0 -o sc_debug.exe sc_debug.c
 */
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>

/* Minimal VEH-based crash catcher */
static void *g_sc_base = NULL;
static DWORD g_sc_size = 0;

static LONG CALLBACK veh_handler(EXCEPTION_POINTERS *ep) {
    DWORD64 rip = ep->ContextRecord->Rip;
    DWORD64 offset = rip - (DWORD64)g_sc_base;

    printf("[CRASH] Exception 0x%08X at RIP=0x%llX\n",
           ep->ExceptionRecord->ExceptionCode, (unsigned long long)rip);

    if (rip >= (DWORD64)g_sc_base && rip < (DWORD64)g_sc_base + g_sc_size) {
        printf("[CRASH] Offset into shellcode: 0x%llX (%llu)\n",
               (unsigned long long)offset, (unsigned long long)offset);
    } else {
        printf("[CRASH] RIP outside shellcode (base=0x%llX, size=%lu)\n",
               (unsigned long long)(DWORD64)g_sc_base, (unsigned long)g_sc_size);
    }

    printf("[CRASH] RAX=0x%llX RBX=0x%llX RCX=0x%llX RDX=0x%llX\n",
           ep->ContextRecord->Rax, ep->ContextRecord->Rbx,
           ep->ContextRecord->Rcx, ep->ContextRecord->Rdx);
    printf("[CRASH] RSI=0x%llX RDI=0x%llX RSP=0x%llX RBP=0x%llX\n",
           ep->ContextRecord->Rsi, ep->ContextRecord->Rdi,
           ep->ContextRecord->Rsp, ep->ContextRecord->Rbp);
    printf("[CRASH] R8=0x%llX R9=0x%llX R12=0x%llX R13=0x%llX R14=0x%llX R15=0x%llX\n",
           ep->ContextRecord->R8, ep->ContextRecord->R9,
           ep->ContextRecord->R12, ep->ContextRecord->R13,
           ep->ContextRecord->R14, ep->ContextRecord->R15);

    /* Read debug stage from config.marker[15] (offset 20 in shellcode) */
    if (g_sc_base) {
        BYTE stage = *((BYTE*)g_sc_base + 20);
        printf("[CRASH] Debug stage: %u (1=entry 2=k32 3=VA_resolved 4=BSS 5=APIs 6=info 7=transport)\n", stage);
        /* Also dump first 32 bytes of config area */
        printf("[CRASH] Config area: ");
        for (int i = 5; i < 30; i++) printf("%02X ", ((BYTE*)g_sc_base)[i]);
        printf("\n");
    }
    printf("[CRASH] RSP alignment: RSP & 0xF = 0x%llX\n",
           ep->ContextRecord->Rsp & 0xF);

    /* Dump bytes around crash */
    printf("[CRASH] Bytes at RIP: ");
    for (int i = -4; i < 16; i++) {
        BYTE *p = (BYTE *)rip + i;
        if (IsBadReadPtr(p, 1)) {
            printf("?? ");
        } else {
            if (i == 0) printf("[");
            printf("%02X", *p);
            if (i == 0) printf("]");
            printf(" ");
        }
    }
    printf("\n");

    fflush(stdout);
    ExitProcess(1);
    return EXCEPTION_CONTINUE_SEARCH;
}

int main(int argc, char **argv) {
    if (argc < 2) { fprintf(stderr, "Usage: %s <shellcode.bin>\n", argv[0]); return 1; }
    const char *path = argv[1];
    if (argc > 1) path = argv[1];

    printf("[*] Loading shellcode from %s\n", path);

    HANDLE hf = CreateFileA(path, GENERIC_READ, FILE_SHARE_READ,
                             NULL, OPEN_EXISTING, 0, NULL);
    if (hf == INVALID_HANDLE_VALUE) {
        printf("[!] Failed to open %s (err=%lu)\n", path, GetLastError());
        return 1;
    }

    g_sc_size = GetFileSize(hf, NULL);
    printf("[*] Size: %lu bytes\n", (unsigned long)g_sc_size);

    g_sc_base = VirtualAlloc(NULL, g_sc_size, MEM_COMMIT | MEM_RESERVE,
                              PAGE_EXECUTE_READWRITE);
    if (!g_sc_base) {
        printf("[!] VirtualAlloc failed\n");
        CloseHandle(hf);
        return 1;
    }

    DWORD rd;
    ReadFile(hf, g_sc_base, g_sc_size, &rd, NULL);
    CloseHandle(hf);
    printf("[*] Loaded at 0x%llX\n", (unsigned long long)(DWORD64)g_sc_base);

    /* Install VEH */
    AddVectoredExceptionHandler(1, veh_handler);

    printf("[*] Executing shellcode in background thread...\n");
    fflush(stdout);

    /* Run shellcode in a thread so we can timeout and inspect */
    HANDLE hThread = CreateThread(NULL, 0, (LPTHREAD_START_ROUTINE)g_sc_base,
                                   NULL, 0, NULL);
    if (!hThread) {
        printf("[!] CreateThread failed\n");
        return 1;
    }

    /* Poll debug stage every 100ms for 20s, printing changes */
    BYTE last_stage = 0;
    for (int i = 0; i < 200; i++) {
        DWORD wr = WaitForSingleObject(hThread, 100);
        if (wr != WAIT_TIMEOUT) {
            printf("[*] Shellcode exited at stage %u\n", *((BYTE*)g_sc_base + 20));
            return 0;
        }
        BYTE stage = *((BYTE*)g_sc_base + 20);
        if (stage != last_stage) {
            printf("[STAGE] %u\n", stage);
            fflush(stdout);
            last_stage = stage;
        }
    }
    /* Read config bytes 12-14 for response debug */
    BYTE b12 = *((BYTE*)g_sc_base + 5 + 12);
    BYTE b13 = *((BYTE*)g_sc_base + 5 + 13);
    BYTE b14 = *((BYTE*)g_sc_base + 5 + 14);
    printf("[*] Timeout. Stage: %u, resp[0..2]: 0x%02X 0x%02X 0x%02X ('%c%c%c')\n",
           last_stage, b14, b13, b12,
           (b14>=0x20&&b14<0x7F)?b14:'?', (b13>=0x20&&b13<0x7F)?b13:'?',
           (b12>=0x20&&b12<0x7F)?b12:'?');
    TerminateThread(hThread, 0);
    return 0;
}
