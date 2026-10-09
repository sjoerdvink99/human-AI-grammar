// Builds data/c_docs.json — the local Standard C Library documentation database (c_documentation_database).
// Rows: name | header | prototype | usage | returns | example
import { writeFileSync } from 'node:fs';
const rows = `
printf|stdio.h|int printf(const char *format, ...);|Writes formatted output to stdout. Conversion specifiers such as %d, %f, %c, %s, %p and %x are replaced by the following arguments.|The number of characters written, or a negative value on error.|printf("x = %d\\n", x);
scanf|stdio.h|int scanf(const char *format, ...);|Reads formatted input from stdin and stores values through the pointer arguments (use & for non-array variables).|The number of input items successfully assigned, or EOF on input failure before any conversion.|int n; scanf("%d", &n);
fprintf|stdio.h|int fprintf(FILE *stream, const char *format, ...);|Like printf, but writes to the given stream, e.g. stderr or an opened file.|The number of characters written, or a negative value on error.|fprintf(stderr, "error: %s\\n", msg);
sprintf|stdio.h|int sprintf(char *str, const char *format, ...);|Writes formatted output into the character array str. The array must be large enough; prefer snprintf.|The number of characters written (excluding the null terminator).|char buf[32]; sprintf(buf, "%d", n);
snprintf|stdio.h|int snprintf(char *str, size_t size, const char *format, ...);|Writes at most size-1 formatted characters into str and always null-terminates when size > 0.|The number of characters that would have been written had size been large enough.|snprintf(buf, sizeof buf, "%s-%d", name, id);
sscanf|stdio.h|int sscanf(const char *str, const char *format, ...);|Reads formatted input from a string instead of stdin.|The number of items assigned, or EOF if input ends before the first conversion.|sscanf("12 34", "%d %d", &a, &b);
getchar|stdio.h|int getchar(void);|Reads the next character from stdin.|The character read as an unsigned char converted to int, or EOF.|int c; while ((c = getchar()) != EOF) putchar(c);
putchar|stdio.h|int putchar(int c);|Writes the character c to stdout.|The character written, or EOF on error.|putchar('\\n');
puts|stdio.h|int puts(const char *s);|Writes the string s and a trailing newline to stdout.|A non-negative value on success, EOF on error.|puts("Hello");
fgets|stdio.h|char *fgets(char *s, int size, FILE *stream);|Reads at most size-1 characters from stream into s, stopping after a newline (which is kept). The result is null-terminated.|s on success, NULL on end of file or error.|char line[100]; fgets(line, sizeof line, stdin);
fputs|stdio.h|int fputs(const char *s, FILE *stream);|Writes the string s to stream without adding a newline.|A non-negative value on success, EOF on error.|fputs("done\\n", stdout);
fopen|stdio.h|FILE *fopen(const char *path, const char *mode);|Opens the file at path. Modes include "r", "w", "a", "r+", and "rb"/"wb" for binary.|A FILE pointer, or NULL if the file cannot be opened.|FILE *f = fopen("data.txt", "r"); if (f == NULL) return 1;
fclose|stdio.h|int fclose(FILE *stream);|Flushes and closes an open stream.|0 on success, EOF on error.|fclose(f);
fread|stdio.h|size_t fread(void *ptr, size_t size, size_t nmemb, FILE *stream);|Reads up to nmemb items of size bytes each from stream into ptr.|The number of complete items read.|int arr[10]; fread(arr, sizeof(int), 10, f);
fwrite|stdio.h|size_t fwrite(const void *ptr, size_t size, size_t nmemb, FILE *stream);|Writes nmemb items of size bytes each from ptr to stream.|The number of complete items written.|fwrite(arr, sizeof(int), 10, f);
fseek|stdio.h|int fseek(FILE *stream, long offset, int whence);|Moves the file position to offset relative to SEEK_SET, SEEK_CUR or SEEK_END.|0 on success, non-zero on error.|fseek(f, 0, SEEK_END);
ftell|stdio.h|long ftell(FILE *stream);|Gets the current file position of stream.|The position in bytes, or -1L on error.|long size = ftell(f);
feof|stdio.h|int feof(FILE *stream);|Tests the end-of-file indicator of stream. It only becomes true after a read attempt fails.|Non-zero if end of file has been reached, otherwise 0.|if (feof(f)) break;
fgetc|stdio.h|int fgetc(FILE *stream);|Reads the next character from stream.|The character as an int, or EOF.|int c = fgetc(f);
perror|stdio.h|void perror(const char *s);|Prints s, a colon and a description of the current errno value to stderr.|Nothing.|if (!f) perror("fopen");
malloc|stdlib.h|void *malloc(size_t size);|Allocates size bytes of uninitialized memory on the heap. Free it with free() when done.|A pointer to the memory, or NULL if allocation fails.|int *a = malloc(n * sizeof(int));
calloc|stdlib.h|void *calloc(size_t nmemb, size_t size);|Allocates zero-initialized memory for an array of nmemb elements of size bytes.|A pointer to the memory, or NULL on failure.|int *a = calloc(n, sizeof(int));
realloc|stdlib.h|void *realloc(void *ptr, size_t size);|Resizes the block pointed to by ptr to size bytes, possibly moving it. Contents are preserved up to the smaller size.|A pointer to the resized block, or NULL on failure (the original block is left unchanged).|int *tmp = realloc(a, 2 * n * sizeof(int)); if (tmp) a = tmp;
free|stdlib.h|void free(void *ptr);|Releases memory previously returned by malloc, calloc or realloc. Passing NULL does nothing; freeing twice is undefined.|Nothing.|free(a); a = NULL;
exit|stdlib.h|void exit(int status);|Terminates the program, flushing open streams. EXIT_SUCCESS and EXIT_FAILURE are portable statuses.|Does not return.|exit(EXIT_FAILURE);
atoi|stdlib.h|int atoi(const char *nptr);|Converts the initial part of a string to int. No error detection; prefer strtol.|The converted value, or 0 if no conversion could be performed.|int n = atoi("42");
atof|stdlib.h|double atof(const char *nptr);|Converts the initial part of a string to double.|The converted value.|double d = atof("3.14");
strtol|stdlib.h|long strtol(const char *nptr, char **endptr, int base);|Converts a string to long in the given base and sets *endptr to the first unconverted character.|The converted value; LONG_MAX/LONG_MIN on overflow with errno set to ERANGE.|char *end; long v = strtol(s, &end, 10);
rand|stdlib.h|int rand(void);|Returns a pseudo-random integer. Seed it once with srand.|An integer between 0 and RAND_MAX.|int die = rand() % 6 + 1;
srand|stdlib.h|void srand(unsigned int seed);|Seeds the pseudo-random generator used by rand.|Nothing.|srand(time(NULL));
abs|stdlib.h|int abs(int j);|Computes the absolute value of an integer.|The absolute value of j.|int d = abs(a - b);
qsort|stdlib.h|void qsort(void *base, size_t nmemb, size_t size, int (*compar)(const void *, const void *));|Sorts an array in place using a comparison function that returns negative, zero or positive.|Nothing.|qsort(arr, n, sizeof(int), cmp_int);
bsearch|stdlib.h|void *bsearch(const void *key, const void *base, size_t nmemb, size_t size, int (*compar)(const void *, const void *));|Binary-searches a sorted array for key.|A pointer to the matching element, or NULL.|int *p = bsearch(&k, arr, n, sizeof(int), cmp_int);
strlen|string.h|size_t strlen(const char *s);|Counts the characters in s before the terminating null character.|The length of the string.|size_t n = strlen("abc"); /* 3 */
strcpy|string.h|char *strcpy(char *dest, const char *src);|Copies src including its null terminator into dest. dest must be large enough.|dest.|strcpy(buf, "hi");
strncpy|string.h|char *strncpy(char *dest, const char *src, size_t n);|Copies at most n characters; dest is not null-terminated if src has n or more characters.|dest.|strncpy(buf, src, sizeof buf - 1); buf[sizeof buf - 1] = '\\0';
strcat|string.h|char *strcat(char *dest, const char *src);|Appends src to the end of dest. dest must have room for both.|dest.|strcat(path, ".txt");
strncat|string.h|char *strncat(char *dest, const char *src, size_t n);|Appends at most n characters of src to dest and null-terminates.|dest.|strncat(buf, s, 5);
strcmp|string.h|int strcmp(const char *s1, const char *s2);|Compares two strings lexicographically.|Negative, zero or positive if s1 is less than, equal to, or greater than s2.|if (strcmp(a, b) == 0) puts("equal");
strncmp|string.h|int strncmp(const char *s1, const char *s2, size_t n);|Compares at most the first n characters of two strings.|Negative, zero or positive as for strcmp.|if (strncmp(s, "GET", 3) == 0) ...
strchr|string.h|char *strchr(const char *s, int c);|Finds the first occurrence of character c in s.|A pointer to the character, or NULL if not found.|char *at = strchr(email, '@');
strrchr|string.h|char *strrchr(const char *s, int c);|Finds the last occurrence of character c in s.|A pointer to the character, or NULL if not found.|char *dot = strrchr(name, '.');
strstr|string.h|char *strstr(const char *haystack, const char *needle);|Finds the first occurrence of the substring needle.|A pointer to the start of the match, or NULL.|if (strstr(line, "error")) ...
strtok|string.h|char *strtok(char *str, const char *delim);|Splits str into tokens separated by delim characters. Pass NULL on later calls to continue. Modifies str.|A pointer to the next token, or NULL when no tokens remain.|for (char *t = strtok(s, " "); t; t = strtok(NULL, " ")) puts(t);
memset|string.h|void *memset(void *s, int c, size_t n);|Fills the first n bytes of s with the byte value c.|s.|memset(arr, 0, sizeof arr);
memcpy|string.h|void *memcpy(void *dest, const void *src, size_t n);|Copies n bytes from src to dest. The regions must not overlap (use memmove otherwise).|dest.|memcpy(copy, arr, n * sizeof(int));
memmove|string.h|void *memmove(void *dest, const void *src, size_t n);|Copies n bytes, handling overlapping regions correctly.|dest.|memmove(arr, arr + 1, (n - 1) * sizeof(int));
memcmp|string.h|int memcmp(const void *s1, const void *s2, size_t n);|Compares the first n bytes of two memory areas.|Negative, zero or positive.|if (memcmp(a, b, n) == 0) ...
isalpha|ctype.h|int isalpha(int c);|Tests whether c is an alphabetic letter.|Non-zero if true, 0 otherwise.|if (isalpha(ch)) letters++;
isdigit|ctype.h|int isdigit(int c);|Tests whether c is a decimal digit '0'–'9'.|Non-zero if true, 0 otherwise.|if (isdigit(ch)) value = value * 10 + (ch - '0');
isspace|ctype.h|int isspace(int c);|Tests for whitespace: space, \\t, \\n, \\v, \\f, \\r.|Non-zero if true, 0 otherwise.|while (isspace(*p)) p++;
isupper|ctype.h|int isupper(int c);|Tests whether c is an uppercase letter.|Non-zero if true, 0 otherwise.|if (isupper(ch)) ...
islower|ctype.h|int islower(int c);|Tests whether c is a lowercase letter.|Non-zero if true, 0 otherwise.|if (islower(ch)) ...
isalnum|ctype.h|int isalnum(int c);|Tests whether c is a letter or a digit.|Non-zero if true, 0 otherwise.|if (isalnum(ch)) ...
toupper|ctype.h|int toupper(int c);|Converts a lowercase letter to uppercase.|The uppercase letter, or c unchanged.|s[i] = toupper(s[i]);
tolower|ctype.h|int tolower(int c);|Converts an uppercase letter to lowercase.|The lowercase letter, or c unchanged.|s[i] = tolower(s[i]);
sqrt|math.h|double sqrt(double x);|Computes the square root of x. Link with -lm.|The square root; a domain error for negative x.|double r = sqrt(2.0);
pow|math.h|double pow(double x, double y);|Computes x raised to the power y. Link with -lm.|x to the power y.|double a = pow(2, 10); /* 1024 */
fabs|math.h|double fabs(double x);|Computes the absolute value of a floating-point number.|The absolute value of x.|if (fabs(a - b) < 1e-9) ...
floor|math.h|double floor(double x);|Rounds x down to the nearest integer value.|The largest integral value not greater than x.|floor(2.7); /* 2.0 */
ceil|math.h|double ceil(double x);|Rounds x up to the nearest integer value.|The smallest integral value not less than x.|ceil(2.1); /* 3.0 */
round|math.h|double round(double x);|Rounds x to the nearest integer, halfway cases away from zero.|The rounded value.|round(2.5); /* 3.0 */
time|time.h|time_t time(time_t *tloc);|Gets the current calendar time in seconds since the epoch.|The current time, or (time_t)-1 on error.|srand(time(NULL));
clock|time.h|clock_t clock(void);|Gets the processor time used by the program. Divide by CLOCKS_PER_SEC for seconds.|Processor time, or (clock_t)-1 if unavailable.|clock_t t = clock(); /* ... */ double s = (double)(clock() - t) / CLOCKS_PER_SEC;
assert|assert.h|void assert(scalar expression);|Aborts the program with a diagnostic message if expression is false (disabled when NDEBUG is defined).|Nothing.|assert(ptr != NULL);
`.trim().split('\n');
const db = {};
for (const r of rows) {
  const [name, header, prototype, usage, returns, example] = r.split('|');
  if (example === undefined) throw new Error('bad row ' + r);
  db[name] = { name, header: `<${header}>`, prototype, usage, returns, example };
}
writeFileSync(new URL('../data/c_docs.json', import.meta.url), JSON.stringify(db, null, 2) + '\n');
console.log(Object.keys(db).length, 'functions');
