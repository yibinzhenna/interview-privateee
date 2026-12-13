import test from "node:test";
import assert from "node:assert/strict";
import {
  buildHarnessPrompt,
  harnessPlacement,
  isVerifiableLanguage,
  JAVA_HARNESS_CLASS,
  runProgram,
  verifyAndRepair
} from "../electron/solutionVerifier";

const problemInfo = {
  problem_statement: "Return the sum of two integers a and b.",
  example_input: "a = 2, b = 3",
  example_output: "5"
};

const CASES: Record<string, { code: string; harness: string; broken: string }> = {
  cpp: {
    code: `#include <vector>
class Solution {
public:
    int add(int a, int b) { return a + b; }
};`,
    harness: `#include <iostream>
int main() {
    int actual = Solution().add(2, 3);
    if (actual == 5) std::cout << "EXAMPLE 1 PASS" << std::endl;
    else std::cout << "EXAMPLE 1 FAIL expected=5 actual=" << actual << std::endl;
    return 0;
}`,
    broken: "int add(int a, int b) { return a + ; }"
  },
  java: {
    code: `import java.util.*;

public class Adder {
    public int add(int a, int b) { return a + b; }
}`,
    harness: `public class ${JAVA_HARNESS_CLASS} {
    public static void main(String[] args) {
        int actual = new Adder().add(2, 3);
        System.out.println(actual == 5 ? "EXAMPLE 1 PASS" : "EXAMPLE 1 FAIL expected=5 actual=" + actual);
    }
}`,
    broken: "class Solution { int add(int a, int b) { return a + ; } }"
  },
  golang: {
    code: `func add(a int, b int) int {
	return a + b
}`,
    harness: `package main

import "fmt"

func main() {
	actual := add(2, 3)
	if actual == 5 {
		fmt.Println("EXAMPLE 1 PASS")
	} else {
		fmt.Printf("EXAMPLE 1 FAIL expected=5 actual=%d\\n", actual)
	}
}`,
    broken: "func add(a int, b int) int { return a + }"
  }
};

const solution = (code: string) => ({
  code,
  thoughts: ["Add the numbers."],
  time_complexity: "O(1)",
  space_complexity: "O(1)"
});

test("Java, C++, and Go are checkable and each prompt says where the harness goes", () => {
  for (const language of ["java", "cpp", "golang"]) assert.ok(isVerifiableLanguage(language));
  assert.match(harnessPlacement("python"), /appended to the end of the solution file/);
  assert.match(harnessPlacement("cpp"), /int main\(\)/);
  assert.match(harnessPlacement("java"), new RegExp(`public class ${JAVA_HARNESS_CLASS}`));
  assert.match(harnessPlacement("golang"), /package main/);
  assert.ok(buildHarnessPrompt(problemInfo, "java", "class A {}").includes(harnessPlacement("java")));
});

for (const [language, { code, harness, broken }] of Object.entries(CASES)) {
  test(`a ${language} solution is compiled, run, and checked against its example`, async (t) => {
    if (!(await runProgram(language, ""))) return t.skip(`${language} is not installed`);
    const { verification } = await verifyAndRepair({
      problemInfo,
      language,
      solution: solution(code),
      complete: async () => "```\n" + harness + "\n```",
      maxRepairs: 0
    });
    assert.equal(verification.message, undefined);
    assert.equal(verification.status, "passed");
    assert.equal(verification.passed, 1);
  });

  test(`a ${language} solution that does not compile is an error with the compiler's message`, async (t) => {
    if (!(await runProgram(language, ""))) return t.skip(`${language} is not installed`);
    const output = await runProgram(language, broken, { harness });
    assert.ok(output);
    assert.notEqual(output.exitCode, 0);
    assert.equal(output.stdout, "");
    assert.ok(output.stderr.trim().length > 0);
  });
}

test("a compiled program that loops forever is stopped by the run time limit", async (t) => {
  if (!(await runProgram("cpp", ""))) return t.skip("cpp is not installed");
  const output = await runProgram("cpp", "int main() { for (;;) {} }", { timeoutMs: 500 });
  assert.equal(output?.timedOut, true);
});

const STANDALONE: Record<string, { code: string; harness: string }> = {
  cpp: {
    code: `#include <iostream>
int main() // {}
{
    int a = 0, b = 0;
    const char* raw = R"x(}")x";
    int big = 1'000'000; char brace = '}';
    if (!raw || big < brace) return 1;
    std::cin >> a >> b;
    if (a > 100) { std::cout << "}" << std::endl; return 1; } // not the end }
    std::cout << a + b << std::endl;
}`,
    harness: `#include <sstream>
int main() {
    std::istringstream in("2 3");
    std::ostringstream out;
    auto* oldIn = std::cin.rdbuf(in.rdbuf());
    auto* oldOut = std::cout.rdbuf(out.rdbuf());
    solution_main();
    std::cin.rdbuf(oldIn);
    std::cout.rdbuf(oldOut);
    std::cout << (out.str() == "5\\n" ? "EXAMPLE 1 PASS" : "EXAMPLE 1 FAIL expected=5 actual=" + out.str()) << std::endl;
    return 0;
}`
  },
  golang: {
    code: `package main

var result int

func main() {
	result = 2 + 3
}`,
    harness: `package main

import "fmt"

func main() {
	solutionMain()
	if result == 5 {
		fmt.Println("EXAMPLE 1 PASS")
	} else {
		fmt.Println("EXAMPLE 1 FAIL expected=5 actual=", result)
	}
}`
  }
};

for (const [language, { code, harness }] of Object.entries(STANDALONE)) {
  test(`a standalone ${language} program with its own main can still be checked`, async (t) => {
    if (!(await runProgram(language, ""))) return t.skip(`${language} is not installed`);
    assert.match(harnessPlacement(language, code), /renamed before compiling: call it as solution_?[mM]ain\(\)/);
    assert.doesNotMatch(harnessPlacement(language, "int add();"), /renamed/);
    const output = await runProgram(language, code, { harness });
    assert.equal(output?.stderr, "");
    assert.match(output?.stdout ?? "", /EXAMPLE 1 PASS/);
    // Without a harness the program keeps its own entry point.
    assert.equal((await runProgram(language, code))?.exitCode, 0);
  });
}
