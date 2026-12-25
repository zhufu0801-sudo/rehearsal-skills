// powershell.exe 和 tar.exe 的替身（同一个程序，看自己叫什么名字）。
// 把参数和当前文件夹写到 Z:\w\ps\，外面的 bridge.py 用 Linux 版 PowerShell 跑，字再传回这个窗口。
#include <stdio.h>
#include <windows.h>

static char utf8[65536];
static wchar_t wide[65536];

static void write_line(HANDLE file, const wchar_t *text) {
  DWORD written;
  int bytes = WideCharToMultiByte(CP_UTF8, 0, text, -1, utf8, sizeof utf8, 0, 0);
  WriteFile(file, utf8, bytes - 1, &written, 0);
  WriteFile(file, "\n", 1, &written, 0);
}

// 窗口里直接写字；输出被转到文件时，用这台电脑的编码写
static void show(const char *text, int length) {
  DWORD written;
  HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE);
  int chars = MultiByteToWideChar(CP_UTF8, 0, text, length, wide, 65536);
  if (WriteConsoleW(out, wide, chars, &written, 0)) return;
  UINT codepage = GetConsoleOutputCP() ? GetConsoleOutputCP() : CP_ACP;
  int bytes = WideCharToMultiByte(codepage, 0, wide, chars, utf8, sizeof utf8, 0, 0);
  WriteFile(out, utf8, bytes, &written, 0);
}

// 把 bridge.py 新写出来的整行显示出来，返回读到哪里
static LONGLONG copy_new_output(const wchar_t *path, LONGLONG position, int finished) {
  static char buffer[16384];
  DWORD share = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;
  HANDLE file = CreateFileW(path, GENERIC_READ, share, 0, OPEN_EXISTING, 0, 0);
  if (file == INVALID_HANDLE_VALUE) return position;
  LARGE_INTEGER start;
  start.QuadPart = position;
  SetFilePointerEx(file, start, 0, FILE_BEGIN);
  DWORD got;
  while (ReadFile(file, buffer, sizeof buffer, &got, 0) && got) {
    int length = got;
    if (!(finished && got < sizeof buffer)) {
      while (length && buffer[length - 1] != '\n') length--;
    }
    if (!length) break;
    show(buffer, length);
    position += length;
    if (length != (int)got) break;
  }
  CloseHandle(file);
  return position;
}

int wmain(int argc, wchar_t **argv) {
  static wchar_t me[4096], folder[4096];
  wchar_t base[64], temporary[128], request[128], output[128], done[128];
  _snwprintf(base, 64, L"Z:\\w\\ps\\%lu-%lu", GetCurrentProcessId(), GetTickCount());
  _snwprintf(temporary, 128, L"%ls.tmp", base);
  _snwprintf(request, 128, L"%ls.req", base);
  _snwprintf(output, 128, L"%ls.out", base);
  _snwprintf(done, 128, L"%ls.done", base);

  HANDLE file = CreateFileW(temporary, GENERIC_WRITE, 0, 0, CREATE_ALWAYS, 0, 0);
  if (file == INVALID_HANDLE_VALUE) {
    fputs("(no bridge)\n", stderr);
    return 1;
  }
  GetModuleFileNameW(0, me, 4096);
  wchar_t *name = wcsrchr(me, L'\\');
  write_line(file, name ? name + 1 : me);
  GetCurrentDirectoryW(4096, folder);
  write_line(file, folder);
  for (int i = 1; i < argc; i++) write_line(file, argv[i]);
  CloseHandle(file);
  MoveFileW(temporary, request);

  LONGLONG position = 0;
  for (int last = 0; !last;) {
    last = GetFileAttributesW(done) != INVALID_FILE_ATTRIBUTES;
    position = copy_new_output(output, position, last);
    if (!last) Sleep(100);
  }

  char code[16] = {0};
  DWORD got = 0;
  file = CreateFileW(done, GENERIC_READ, FILE_SHARE_READ, 0, OPEN_EXISTING, 0, 0);
  if (file != INVALID_HANDLE_VALUE) {
    ReadFile(file, code, 15, &got, 0);
    CloseHandle(file);
  }
  return atoi(code);
}
