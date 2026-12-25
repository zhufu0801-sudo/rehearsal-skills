// where.exe 的替身：Wine 自带的是空壳。支持 where [/q] 名字…，照 PATHEXT 在当前文件夹和 PATH 里找。
#include <stdio.h>
#include <wchar.h>
#include <windows.h>

static wchar_t path[32768], folders[33000], extensions[2048], candidate[33000], full[33000];

static void print(const wchar_t *text, DWORD handle) {
  char buffer[8192];
  DWORD written;
  UINT codepage = GetConsoleOutputCP() ? GetConsoleOutputCP() : CP_ACP;
  int bytes = WideCharToMultiByte(codepage, 0, text, -1, buffer, sizeof buffer, 0, 0);
  if (bytes > 1) WriteFile(GetStdHandle(handle), buffer, bytes - 1, &written, 0);
}

static int check(const wchar_t *folder, const wchar_t *name, const wchar_t *extension, int quiet) {
  _snwprintf(candidate, 33000, L"%ls\\%ls%ls", folder, name, extension);
  DWORD attributes = GetFileAttributesW(candidate);
  if (attributes == INVALID_FILE_ATTRIBUTES || (attributes & FILE_ATTRIBUTE_DIRECTORY)) return 0;
  if (!quiet) {
    GetFullPathNameW(candidate, 33000, full, 0);
    print(full, STD_OUTPUT_HANDLE);
    print(L"\r\n", STD_OUTPUT_HANDLE);
  }
  return 1;
}

static int find(const wchar_t *name, int quiet) {
  int hits = 0;
  wchar_t *next_folder = 0;
  _snwprintf(folders, 33000, L".;%ls", path);
  for (wchar_t *f = wcstok_s(folders, L";", &next_folder); f; f = wcstok_s(0, L";", &next_folder)) {
    if (wcschr(name, L'.')) hits += check(f, name, L"", quiet);
    wchar_t list[2100], *next_extension = 0;
    _snwprintf(list, 2100, L"%ls", extensions);
    for (wchar_t *e = wcstok_s(list, L";", &next_extension); e; e = wcstok_s(0, L";", &next_extension)) {
      hits += check(f, name, e, quiet);
    }
  }
  return hits;
}

int wmain(int argc, wchar_t **argv) {
  int quiet = 0, asked = 0, missing = 0;
  GetEnvironmentVariableW(L"PATH", path, 32768);
  if (!GetEnvironmentVariableW(L"PATHEXT", extensions, 2048)) wcscpy(extensions, L".COM;.EXE;.BAT;.CMD");
  for (int i = 1; i < argc; i++) {
    if (!_wcsicmp(argv[i], L"/q")) {
      quiet = 1;
      continue;
    }
    asked = 1;
    if (!find(argv[i], quiet)) missing = 1;
  }
  if (!asked) return 2;
  if (missing && !quiet) print(L"INFO: Could not find files for the given pattern(s).\r\n", STD_ERROR_HANDLE);
  return missing;
}
