/* Minimal shellcode runner — allocates RWX, loads file, executes */
#include <windows.h>
#include <stdio.h>

int main(int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "Usage: %s <shellcode.bin>\n", argv[0]);
        return 1;
    }
    HANDLE f = CreateFileA(argv[1], GENERIC_READ, FILE_SHARE_READ, NULL,
                           OPEN_EXISTING, 0, NULL);
    if (f == INVALID_HANDLE_VALUE) {
        fprintf(stderr, "Failed to open %s\n", argv[1]);
        return 1;
    }
    DWORD sz = GetFileSize(f, NULL);
    void *buf = VirtualAlloc(NULL, sz, MEM_COMMIT|MEM_RESERVE, PAGE_EXECUTE_READWRITE);
    DWORD rd;
    ReadFile(f, buf, sz, &rd, NULL);
    CloseHandle(f);
    ((void(*)())buf)();
    return 0;
}
