// c_documentation_database_1 and tool_3 match.
import type { CDoc } from '../shared/types.ts';

type Row = [name: string, header: string, signature: string, description: string, returns: string, example?: string];

const ROWS: Row[] = [
  // stdio.h
  ['printf', 'stdio.h', 'int printf(const char *format, ...);', 'Writes formatted output to stdout according to the format string (%d, %s, %f, %c, %p, ...).', 'Number of characters printed, or a negative value on error.', 'printf("x = %d\\n", x);'],
  ['fprintf', 'stdio.h', 'int fprintf(FILE *stream, const char *format, ...);', 'Writes formatted output to the given stream, e.g. stderr or a file opened with fopen.', 'Number of characters written, or a negative value on error.', 'fprintf(stderr, "error: %s\\n", msg);'],
  ['sprintf', 'stdio.h', 'int sprintf(char *str, const char *format, ...);', 'Writes formatted output into a character array. Does not check the buffer size; prefer snprintf.', 'Number of characters written (excluding the terminating null byte).'],
  ['snprintf', 'stdio.h', 'int snprintf(char *str, size_t size, const char *format, ...);', 'Writes at most size-1 formatted characters into str and always null-terminates (when size > 0).', 'Number of characters that would have been written had size been large enough.', 'snprintf(buf, sizeof buf, "%d", n);'],
  ['scanf', 'stdio.h', 'int scanf(const char *format, ...);', 'Reads formatted input from stdin. Arguments must be pointers to where values are stored.', 'Number of input items successfully assigned, or EOF on input failure.', 'if (scanf("%d", &n) != 1) { /* handle error */ }'],
  ['fscanf', 'stdio.h', 'int fscanf(FILE *stream, const char *format, ...);', 'Reads formatted input from a stream.', 'Number of items assigned, or EOF.'],
  ['sscanf', 'stdio.h', 'int sscanf(const char *str, const char *format, ...);', 'Reads formatted input from a string.', 'Number of items assigned, or EOF.'],
  ['getchar', 'stdio.h', 'int getchar(void);', 'Reads the next character from stdin.', 'The character as an unsigned char cast to int, or EOF.'],
  ['putchar', 'stdio.h', 'int putchar(int c);', 'Writes the character c to stdout.', 'The character written, or EOF on error.'],
  ['puts', 'stdio.h', 'int puts(const char *s);', 'Writes the string s and a trailing newline to stdout.', 'A non-negative value on success, EOF on error.'],
  ['fgets', 'stdio.h', 'char *fgets(char *s, int size, FILE *stream);', 'Reads at most size-1 characters from stream into s, stopping after a newline (which is kept) or EOF. Always null-terminates.', 's on success, NULL on error or when EOF occurs before any characters are read.', 'fgets(line, sizeof line, stdin);'],
  ['fputs', 'stdio.h', 'int fputs(const char *s, FILE *stream);', 'Writes the string s to stream, without adding a newline.', 'A non-negative number on success, EOF on error.'],
  ['getline', 'stdio.h', 'ssize_t getline(char **lineptr, size_t *n, FILE *stream);', 'POSIX. Reads an entire line, growing *lineptr with realloc as needed. The caller must free the buffer.', 'Number of characters read including the newline, or -1 on failure/EOF.'],
  ['fopen', 'stdio.h', 'FILE *fopen(const char *path, const char *mode);', 'Opens the file at path with the given mode ("r", "w", "a", "r+", ...).', 'A FILE pointer, or NULL on failure (errno is set).', 'FILE *f = fopen("data.txt", "r");\nif (f == NULL) { perror("fopen"); }'],
  ['fclose', 'stdio.h', 'int fclose(FILE *stream);', 'Flushes and closes a stream.', '0 on success, EOF on error.'],
  ['fread', 'stdio.h', 'size_t fread(void *ptr, size_t size, size_t nmemb, FILE *stream);', 'Reads nmemb items of size bytes each from stream into ptr.', 'Number of items read (may be less than nmemb at EOF or on error).'],
  ['fwrite', 'stdio.h', 'size_t fwrite(const void *ptr, size_t size, size_t nmemb, FILE *stream);', 'Writes nmemb items of size bytes each from ptr to stream.', 'Number of items written.'],
  ['fgetc', 'stdio.h', 'int fgetc(FILE *stream);', 'Reads the next character from stream.', 'The character as int, or EOF.'],
  ['fputc', 'stdio.h', 'int fputc(int c, FILE *stream);', 'Writes a character to stream.', 'The character written, or EOF.'],
  ['fseek', 'stdio.h', 'int fseek(FILE *stream, long offset, int whence);', 'Moves the file position (whence is SEEK_SET, SEEK_CUR or SEEK_END).', '0 on success, -1 on error.'],
  ['ftell', 'stdio.h', 'long ftell(FILE *stream);', 'Returns the current file position.', 'The position, or -1 on error.'],
  ['rewind', 'stdio.h', 'void rewind(FILE *stream);', 'Sets the file position to the beginning of the stream.', 'Nothing.'],
  ['feof', 'stdio.h', 'int feof(FILE *stream);', 'Tests the end-of-file indicator. It becomes true only after a read has failed at EOF.', 'Non-zero if the EOF indicator is set.'],
  ['fflush', 'stdio.h', 'int fflush(FILE *stream);', 'Writes any buffered output of stream.', '0 on success, EOF on error.'],
  ['perror', 'stdio.h', 'void perror(const char *s);', 'Prints s, a colon, and a description of the current errno value to stderr.', 'Nothing.'],
  // stdlib.h
  ['malloc', 'stdlib.h', 'void *malloc(size_t size);', 'Allocates size bytes of uninitialized heap memory.', 'Pointer to the memory, or NULL if allocation fails. Free it with free().', 'int *a = malloc(n * sizeof *a);\nif (a == NULL) { /* handle */ }'],
  ['calloc', 'stdlib.h', 'void *calloc(size_t nmemb, size_t size);', 'Allocates zero-initialized memory for an array of nmemb elements of size bytes.', 'Pointer to the memory, or NULL on failure.'],
  ['realloc', 'stdlib.h', 'void *realloc(void *ptr, size_t size);', 'Resizes the block at ptr to size bytes, possibly moving it. Contents are preserved up to the smaller size.', 'Pointer to the new block, or NULL on failure (the old block is left untouched).', 'int *tmp = realloc(a, new_n * sizeof *a);\nif (tmp) a = tmp;'],
  ['free', 'stdlib.h', 'void free(void *ptr);', 'Releases memory obtained from malloc/calloc/realloc. Freeing NULL is a no-op; freeing twice is undefined behavior.', 'Nothing.'],
  ['exit', 'stdlib.h', 'void exit(int status);', 'Terminates the program, flushing streams. Use EXIT_SUCCESS or EXIT_FAILURE.', 'Does not return.'],
  ['atoi', 'stdlib.h', 'int atoi(const char *nptr);', 'Converts the initial part of a string to int. No error detection; prefer strtol.', 'The converted value (0 if no conversion).'],
  ['atof', 'stdlib.h', 'double atof(const char *nptr);', 'Converts the initial part of a string to double.', 'The converted value.'],
  ['strtol', 'stdlib.h', 'long strtol(const char *nptr, char **endptr, int base);', 'Converts a string to long in the given base; *endptr is set to the first unconverted character.', 'The converted value; LONG_MIN/LONG_MAX with errno=ERANGE on overflow.', 'char *end;\nlong v = strtol(s, &end, 10);'],
  ['strtod', 'stdlib.h', 'double strtod(const char *nptr, char **endptr);', 'Converts a string to double.', 'The converted value.'],
  ['abs', 'stdlib.h', 'int abs(int j);', 'Computes the absolute value of an int.', '|j|.'],
  ['rand', 'stdlib.h', 'int rand(void);', 'Returns a pseudo-random integer in [0, RAND_MAX].', 'The pseudo-random number.'],
  ['srand', 'stdlib.h', 'void srand(unsigned int seed);', 'Seeds the generator used by rand(), commonly srand(time(NULL)).', 'Nothing.'],
  ['qsort', 'stdlib.h', 'void qsort(void *base, size_t nmemb, size_t size, int (*compar)(const void *, const void *));', 'Sorts an array in place using the comparison function, which returns <0, 0 or >0.', 'Nothing.'],
  ['bsearch', 'stdlib.h', 'void *bsearch(const void *key, const void *base, size_t nmemb, size_t size, int (*compar)(const void *, const void *));', 'Binary-searches a sorted array.', 'Pointer to a matching element, or NULL.'],
  // string.h
  ['strlen', 'string.h', 'size_t strlen(const char *s);', 'Counts the characters before the terminating null byte.', 'The length of s.'],
  ['strcpy', 'string.h', 'char *strcpy(char *dest, const char *src);', 'Copies src including its null byte into dest. dest must be large enough.', 'dest.'],
  ['strncpy', 'string.h', 'char *strncpy(char *dest, const char *src, size_t n);', 'Copies at most n bytes; dest is NOT null-terminated if src is n bytes or longer.', 'dest.'],
  ['strcat', 'string.h', 'char *strcat(char *dest, const char *src);', 'Appends src to the end of dest. dest must have room.', 'dest.'],
  ['strncat', 'string.h', 'char *strncat(char *dest, const char *src, size_t n);', 'Appends at most n characters of src to dest and null-terminates.', 'dest.'],
  ['strcmp', 'string.h', 'int strcmp(const char *s1, const char *s2);', 'Compares two strings lexicographically. Do not compare strings with ==.', '<0, 0 or >0 if s1 is less than, equal to or greater than s2.', 'if (strcmp(a, b) == 0) { /* equal */ }'],
  ['strncmp', 'string.h', 'int strncmp(const char *s1, const char *s2, size_t n);', 'Compares at most n characters.', '<0, 0 or >0.'],
  ['strchr', 'string.h', 'char *strchr(const char *s, int c);', 'Finds the first occurrence of c in s.', 'Pointer to the character, or NULL.'],
  ['strrchr', 'string.h', 'char *strrchr(const char *s, int c);', 'Finds the last occurrence of c in s.', 'Pointer to the character, or NULL.'],
  ['strstr', 'string.h', 'char *strstr(const char *haystack, const char *needle);', 'Finds the first occurrence of needle in haystack.', 'Pointer to the start of the match, or NULL.'],
  ['strtok', 'string.h', 'char *strtok(char *str, const char *delim);', 'Splits str into tokens separated by delim. Pass str on the first call and NULL afterwards. Modifies str.', 'Pointer to the next token, or NULL when none remain.'],
  ['strdup', 'string.h', 'char *strdup(const char *s);', 'Returns a heap-allocated copy of s (free it later).', 'Pointer to the copy, or NULL.'],
  ['memcpy', 'string.h', 'void *memcpy(void *dest, const void *src, size_t n);', 'Copies n bytes; the regions must not overlap.', 'dest.'],
  ['memmove', 'string.h', 'void *memmove(void *dest, const void *src, size_t n);', 'Copies n bytes; regions may overlap.', 'dest.'],
  ['memset', 'string.h', 'void *memset(void *s, int c, size_t n);', 'Fills n bytes of s with the byte c.', 's.'],
  ['memcmp', 'string.h', 'int memcmp(const void *s1, const void *s2, size_t n);', 'Compares n bytes.', '<0, 0 or >0.'],
  // ctype.h
  ['isdigit', 'ctype.h', 'int isdigit(int c);', 'Tests for a decimal digit 0–9.', 'Non-zero if true.'],
  ['isalpha', 'ctype.h', 'int isalpha(int c);', 'Tests for an alphabetic character.', 'Non-zero if true.'],
  ['isalnum', 'ctype.h', 'int isalnum(int c);', 'Tests for a letter or digit.', 'Non-zero if true.'],
  ['isspace', 'ctype.h', 'int isspace(int c);', 'Tests for white space (space, \\t, \\n, \\v, \\f, \\r).', 'Non-zero if true.'],
  ['isupper', 'ctype.h', 'int isupper(int c);', 'Tests for an uppercase letter.', 'Non-zero if true.'],
  ['islower', 'ctype.h', 'int islower(int c);', 'Tests for a lowercase letter.', 'Non-zero if true.'],
  ['toupper', 'ctype.h', 'int toupper(int c);', 'Converts a lowercase letter to uppercase.', 'The converted character, or c unchanged.'],
  ['tolower', 'ctype.h', 'int tolower(int c);', 'Converts an uppercase letter to lowercase.', 'The converted character, or c unchanged.'],
  // math.h
  ['sqrt', 'math.h', 'double sqrt(double x);', 'Square root. Link with -lm.', 'The square root of x.'],
  ['pow', 'math.h', 'double pow(double x, double y);', 'Raises x to the power y. Link with -lm.', 'x^y.'],
  ['fabs', 'math.h', 'double fabs(double x);', 'Absolute value of a double.', '|x|.'],
  ['floor', 'math.h', 'double floor(double x);', 'Largest integral value not greater than x.', 'The rounded value.'],
  ['ceil', 'math.h', 'double ceil(double x);', 'Smallest integral value not less than x.', 'The rounded value.'],
  // time.h, assert.h, unistd.h, pthread.h
  ['time', 'time.h', 'time_t time(time_t *tloc);', 'Returns the current calendar time in seconds since the Epoch.', 'The time, or (time_t)-1 on error.'],
  ['assert', 'assert.h', 'void assert(scalar expression);', 'Aborts the program with a message if expression is false (disabled by NDEBUG).', 'Nothing.'],
  ['fork', 'unistd.h', 'pid_t fork(void);', 'Creates a child process that is a copy of the caller.', '0 in the child, the child PID in the parent, -1 on error.'],
  ['execvp', 'unistd.h', 'int execvp(const char *file, char *const argv[]);', 'Replaces the current process image, searching PATH for file. argv must end with NULL.', 'Returns only on error (-1).'],
  ['pipe', 'unistd.h', 'int pipe(int pipefd[2]);', 'Creates a unidirectional pipe: pipefd[0] for reading, pipefd[1] for writing.', '0 on success, -1 on error.'],
  ['read', 'unistd.h', 'ssize_t read(int fd, void *buf, size_t count);', 'Reads up to count bytes from a file descriptor.', 'Bytes read, 0 at EOF, -1 on error.'],
  ['write', 'unistd.h', 'ssize_t write(int fd, const void *buf, size_t count);', 'Writes up to count bytes to a file descriptor.', 'Bytes written, or -1 on error.'],
  ['close', 'unistd.h', 'int close(int fd);', 'Closes a file descriptor.', '0 on success, -1 on error.'],
  ['dup2', 'unistd.h', 'int dup2(int oldfd, int newfd);', 'Makes newfd a copy of oldfd, closing newfd first if needed.', 'newfd, or -1 on error.'],
  ['waitpid', 'sys/wait.h', 'pid_t waitpid(pid_t pid, int *wstatus, int options);', 'Waits for a child process to change state.', 'The child PID, 0 with WNOHANG, or -1 on error.'],
  ['wait', 'sys/wait.h', 'pid_t wait(int *wstatus);', 'Waits for any child process to terminate.', 'The child PID, or -1 on error.'],
  ['pthread_create', 'pthread.h', 'int pthread_create(pthread_t *thread, const pthread_attr_t *attr, void *(*start)(void *), void *arg);', 'Starts a new thread running start(arg).', '0 on success, an error number otherwise.'],
  ['pthread_join', 'pthread.h', 'int pthread_join(pthread_t thread, void **retval);', 'Waits for a thread to finish.', '0 on success, an error number otherwise.'],
  ['pthread_mutex_lock', 'pthread.h', 'int pthread_mutex_lock(pthread_mutex_t *mutex);', 'Locks a mutex, blocking until it is available.', '0 on success.'],
  ['pthread_mutex_unlock', 'pthread.h', 'int pthread_mutex_unlock(pthread_mutex_t *mutex);', 'Unlocks a mutex.', '0 on success.'],
];

export const C_DOCUMENTATION_DATABASE: CDoc[] = ROWS.map(([name, header, signature, description, returns, example]) => ({
  name, header, signature, description, returns, example: example?.replace(/\\n/g, '\n'),
}));

const INDEX = new Map(C_DOCUMENTATION_DATABASE.map((d) => [d.name, d]));

/** tool_3 match: function names → documentation entries (unknown names are dropped). */
export function matchFunctionDocs(functionNames: string[]): CDoc[] {
  const seen = new Set<string>();
  const out: CDoc[] = [];
  for (const raw of functionNames) {
    const name = raw.trim().replace(/\(.*$/, '');
    const doc = INDEX.get(name);
    if (doc && !seen.has(name)) {
      seen.add(name);
      out.push(doc);
    }
  }
  return out;
}
