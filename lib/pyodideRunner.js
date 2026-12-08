export function runPython(code, input = "", timeout = 5000) {
  return new Promise((resolve) => {

    const worker = new Worker(
      "/pyodide-worker.js",
      { type: "module" }
    );

    let timer;

    function finish(result) {
      clearTimeout(timer);
      worker.terminate();
      resolve(result);
    }

    // Allow time to download and initialize Python.
    timer = setTimeout(() => {
      finish({
        stdout: "",
        stderr: "Python initialization timed out.",
        exitCode: 1
      });
    }, 60000);

    worker.onmessage = (event) => {
      const data = event.data;

      if (data.type === "ready") {
        clearTimeout(timer);

        // Limit Python execution time.
        timer = setTimeout(() => {
          finish({
            stdout: "",
            stderr: "Time Limit Exceeded",
            exitCode: 1
          });
        }, timeout);

        worker.postMessage({ code, input });
      }

      if (data.type === "result") {
        finish(data);
      }

      if (data.type === "error") {
        finish({
          stdout: "",
          stderr: data.error,
          exitCode: 1
        });
      }
    };

    worker.onerror = (error) => {
      finish({
        stdout: "",
        stderr: error.message || "Python execution failed.",
        exitCode: 1
      });
    };
  });
}