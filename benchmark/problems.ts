// Benchmark problems. Every solution is a function named `solve`, so one
// harness can call any model's answer in any supported language.

export type CompareMode = "exact" | "unordered" | "nested-unordered";

export interface BenchmarkCase {
  args: unknown[];
  expected: unknown;
}

export interface BenchmarkProblem {
  id: string;
  title: string;
  topic: string;
  difficulty: "easy" | "medium" | "hard";
  params: string[];
  statement: string;
  constraints: string;
  compare: CompareMode;
  cases: BenchmarkCase[];
  /** Known-correct answers, used to check the cases and for the offline run. */
  reference: { python: string; javascript: string };
}

type Row = [
  id: string,
  title: string,
  topic: string,
  difficulty: BenchmarkProblem["difficulty"],
  params: string,
  statement: string,
  constraints: string,
  cases: [unknown[], unknown][],
  python: string,
  javascript: string,
  compare?: CompareMode
];

const ROWS: Row[] = [
  ["two-sum", "Two Sum", "hash map", "easy", "nums, target",
    "Return the indices of the two numbers in nums that add up to target. Exactly one answer exists.",
    "2 <= len(nums) <= 10^4",
    [[[[2, 7, 11, 15], 9], [0, 1]], [[[3, 2, 4], 6], [1, 2]], [[[3, 3], 6], [0, 1]]],
    `def solve(nums, target):
    seen = {}
    for i, n in enumerate(nums):
        if target - n in seen:
            return [seen[target - n], i]
        seen[n] = i`,
    `function solve(nums, target) {
  const seen = new Map();
  for (let i = 0; i < nums.length; i++) {
    if (seen.has(target - nums[i])) return [seen.get(target - nums[i]), i];
    seen.set(nums[i], i);
  }
}`, "unordered"],
  ["contains-duplicate", "Contains Duplicate", "hash map", "easy", "nums",
    "Return true if any value appears at least twice in nums, otherwise false.",
    "1 <= len(nums) <= 10^5",
    [[[[1, 2, 3, 1]], true], [[[1, 2, 3, 4]], false], [[[7]], false]],
    `def solve(nums):
    return len(set(nums)) != len(nums)`,
    `function solve(nums) {
  return new Set(nums).size !== nums.length;
}`],
  ["valid-anagram", "Valid Anagram", "hash map", "easy", "s, t",
    "Return true if t is an anagram of s, otherwise false.",
    "1 <= len(s), len(t) <= 5 * 10^4; lowercase letters",
    [[["anagram", "nagaram"], true], [["rat", "car"], false], [["a", "ab"], false]],
    `def solve(s, t):
    return sorted(s) == sorted(t)`,
    `function solve(s, t) {
  return s.split("").sort().join("") === t.split("").sort().join("");
}`],
  ["group-anagrams", "Group Anagrams", "hash map", "medium", "strs",
    "Group the strings that are anagrams of each other. Return the groups in any order.",
    "1 <= len(strs) <= 10^4",
    [[[["eat", "tea", "tan", "ate", "nat", "bat"]], [["bat"], ["nat", "tan"], ["ate", "eat", "tea"]]], [[[""]], [[""]]], [[["a"]], [["a"]]]],
    `def solve(strs):
    groups = {}
    for s in strs:
        groups.setdefault("".join(sorted(s)), []).append(s)
    return list(groups.values())`,
    `function solve(strs) {
  const groups = new Map();
  for (const s of strs) {
    const key = s.split("").sort().join("");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  return [...groups.values()];
}`, "nested-unordered"],
  ["top-k-frequent", "Top K Frequent Elements", "hash map", "medium", "nums, k",
    "Return the k most frequent values in nums, in any order. The answer is unique.",
    "1 <= len(nums) <= 10^5",
    [[[[1, 1, 1, 2, 2, 3], 2], [1, 2]], [[[1], 1], [1]], [[[4, 4, 5, 5, 5, 6], 1], [5]]],
    `def solve(nums, k):
    from collections import Counter
    return [n for n, _ in Counter(nums).most_common(k)]`,
    `function solve(nums, k) {
  const count = new Map();
  for (const n of nums) count.set(n, (count.get(n) || 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map((e) => e[0]);
}`, "unordered"],
  ["product-except-self", "Product of Array Except Self", "arrays", "medium", "nums",
    "Return an array where element i is the product of every element of nums except nums[i]. Do not use division.",
    "2 <= len(nums) <= 10^5",
    [[[[1, 2, 3, 4]], [24, 12, 8, 6]], [[[-1, 1, 0, -3, 3]], [0, 0, 9, 0, 0]], [[[2, 3]], [3, 2]]],
    `def solve(nums):
    out = [1] * len(nums)
    left = 1
    for i in range(len(nums)):
        out[i] = left
        left *= nums[i]
    right = 1
    for i in range(len(nums) - 1, -1, -1):
        out[i] *= right
        right *= nums[i]
    return out`,
    `function solve(nums) {
  const out = new Array(nums.length).fill(1);
  let left = 1;
  for (let i = 0; i < nums.length; i++) { out[i] = left; left *= nums[i]; }
  let right = 1;
  for (let i = nums.length - 1; i >= 0; i--) { out[i] *= right; right *= nums[i]; }
  return out;
}`],
  ["longest-consecutive", "Longest Consecutive Sequence", "hash map", "medium", "nums",
    "Return the length of the longest run of consecutive integers that can be formed from values in nums.",
    "0 <= len(nums) <= 10^5; must run in O(n)",
    [[[[100, 4, 200, 1, 3, 2]], 4], [[[0, 3, 7, 2, 5, 8, 4, 6, 0, 1]], 9], [[[]], 0]],
    `def solve(nums):
    s = set(nums)
    best = 0
    for n in s:
        if n - 1 not in s:
            m = n
            while m + 1 in s:
                m += 1
            best = max(best, m - n + 1)
    return best`,
    `function solve(nums) {
  const s = new Set(nums);
  let best = 0;
  for (const n of s) {
    if (!s.has(n - 1)) {
      let m = n;
      while (s.has(m + 1)) m++;
      best = Math.max(best, m - n + 1);
    }
  }
  return best;
}`],
  ["max-subarray", "Maximum Subarray", "arrays", "medium", "nums",
    "Return the largest sum of any contiguous non-empty subarray of nums.",
    "1 <= len(nums) <= 10^5",
    [[[[-2, 1, -3, 4, -1, 2, 1, -5, 4]], 6], [[[1]], 1], [[[5, 4, -1, 7, 8]], 23], [[[-3, -2, -5]], -2]],
    `def solve(nums):
    best = cur = nums[0]
    for n in nums[1:]:
        cur = max(n, cur + n)
        best = max(best, cur)
    return best`,
    `function solve(nums) {
  let best = nums[0], cur = nums[0];
  for (let i = 1; i < nums.length; i++) {
    cur = Math.max(nums[i], cur + nums[i]);
    best = Math.max(best, cur);
  }
  return best;
}`],
  ["max-product-subarray", "Maximum Product Subarray", "arrays", "medium", "nums",
    "Return the largest product of any contiguous non-empty subarray of nums.",
    "1 <= len(nums) <= 2 * 10^4",
    [[[[2, 3, -2, 4]], 6], [[[-2, 0, -1]], 0], [[[-2, 3, -4]], 24], [[[-2]], -2]],
    `def solve(nums):
    best = hi = lo = nums[0]
    for n in nums[1:]:
        hi, lo = max(n, hi * n, lo * n), min(n, hi * n, lo * n)
        best = max(best, hi)
    return best`,
    `function solve(nums) {
  let best = nums[0], hi = nums[0], lo = nums[0];
  for (let i = 1; i < nums.length; i++) {
    const n = nums[i], a = hi * n, b = lo * n;
    hi = Math.max(n, a, b);
    lo = Math.min(n, a, b);
    best = Math.max(best, hi);
  }
  return best;
}`],
  ["best-time-stock", "Best Time to Buy and Sell Stock", "arrays", "easy", "prices",
    "Return the maximum profit from buying on one day and selling on a later day, or 0 if no profit is possible.",
    "1 <= len(prices) <= 10^5",
    [[[[7, 1, 5, 3, 6, 4]], 5], [[[7, 6, 4, 3, 1]], 0], [[[2, 4, 1]], 2]],
    `def solve(prices):
    low, best = prices[0], 0
    for p in prices:
        low = min(low, p)
        best = max(best, p - low)
    return best`,
    `function solve(prices) {
  let low = prices[0], best = 0;
  for (const p of prices) {
    low = Math.min(low, p);
    best = Math.max(best, p - low);
  }
  return best;
}`],
  ["valid-palindrome", "Valid Palindrome", "two pointers", "easy", "s",
    "Return true if s reads the same forwards and backwards after lowercasing and removing every character that is not a letter or digit.",
    "1 <= len(s) <= 2 * 10^5; printable ASCII",
    [[["A man, a plan, a canal: Panama"], true], [["race a car"], false], [[" "], true], [["0P"], false]],
    `def solve(s):
    t = [c.lower() for c in s if c.isalnum()]
    return t == t[::-1]`,
    `function solve(s) {
  const t = s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return t === t.split("").reverse().join("");
}`],
  ["three-sum", "3Sum", "two pointers", "medium", "nums",
    "Return all unique triplets of values from nums that sum to zero. Triplets and their values may be in any order.",
    "3 <= len(nums) <= 3000",
    [[[[-1, 0, 1, 2, -1, -4]], [[-1, -1, 2], [-1, 0, 1]]], [[[0, 1, 1]], []], [[[0, 0, 0, 0]], [[0, 0, 0]]]],
    `def solve(nums):
    nums = sorted(nums)
    out = []
    for i in range(len(nums) - 2):
        if i and nums[i] == nums[i - 1]:
            continue
        lo, hi = i + 1, len(nums) - 1
        while lo < hi:
            s = nums[i] + nums[lo] + nums[hi]
            if s < 0:
                lo += 1
            elif s > 0:
                hi -= 1
            else:
                out.append([nums[i], nums[lo], nums[hi]])
                lo += 1
                while lo < hi and nums[lo] == nums[lo - 1]:
                    lo += 1
    return out`,
    `function solve(nums) {
  nums = [...nums].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nums.length - 2; i++) {
    if (i && nums[i] === nums[i - 1]) continue;
    let lo = i + 1, hi = nums.length - 1;
    while (lo < hi) {
      const s = nums[i] + nums[lo] + nums[hi];
      if (s < 0) lo++;
      else if (s > 0) hi--;
      else {
        out.push([nums[i], nums[lo], nums[hi]]);
        lo++;
        while (lo < hi && nums[lo] === nums[lo - 1]) lo++;
      }
    }
  }
  return out;
}`, "nested-unordered"],
  ["container-most-water", "Container With Most Water", "two pointers", "medium", "height",
    "Each height[i] is a vertical line at x = i. Return the largest area of water held between two lines and the x-axis.",
    "2 <= len(height) <= 10^5",
    [[[[1, 8, 6, 2, 5, 4, 8, 3, 7]], 49], [[[1, 1]], 1], [[[4, 3, 2, 1, 4]], 16]],
    `def solve(height):
    lo, hi, best = 0, len(height) - 1, 0
    while lo < hi:
        best = max(best, (hi - lo) * min(height[lo], height[hi]))
        if height[lo] < height[hi]:
            lo += 1
        else:
            hi -= 1
    return best`,
    `function solve(height) {
  let lo = 0, hi = height.length - 1, best = 0;
  while (lo < hi) {
    best = Math.max(best, (hi - lo) * Math.min(height[lo], height[hi]));
    if (height[lo] < height[hi]) lo++;
    else hi--;
  }
  return best;
}`],
  ["trapping-rain-water", "Trapping Rain Water", "two pointers", "hard", "height",
    "Given bar heights of width 1, return how many units of rain water are trapped between the bars.",
    "1 <= len(height) <= 2 * 10^4",
    [[[[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], 6], [[[4, 2, 0, 3, 2, 5]], 9], [[[3]], 0]],
    `def solve(height):
    lo, hi = 0, len(height) - 1
    left = right = total = 0
    while lo < hi:
        if height[lo] < height[hi]:
            left = max(left, height[lo])
            total += left - height[lo]
            lo += 1
        else:
            right = max(right, height[hi])
            total += right - height[hi]
            hi -= 1
    return total`,
    `function solve(height) {
  let lo = 0, hi = height.length - 1, left = 0, right = 0, total = 0;
  while (lo < hi) {
    if (height[lo] < height[hi]) {
      left = Math.max(left, height[lo]);
      total += left - height[lo++];
    } else {
      right = Math.max(right, height[hi]);
      total += right - height[hi--];
    }
  }
  return total;
}`],
  ["longest-substring-no-repeat", "Longest Substring Without Repeating Characters", "sliding window", "medium", "s",
    "Return the length of the longest substring of s with no repeated character.",
    "0 <= len(s) <= 5 * 10^4",
    [[["abcabcbb"], 3], [["bbbbb"], 1], [["pwwkew"], 3], [[""], 0]],
    `def solve(s):
    last, start, best = {}, 0, 0
    for i, c in enumerate(s):
        if c in last and last[c] >= start:
            start = last[c] + 1
        last[c] = i
        best = max(best, i - start + 1)
    return best`,
    `function solve(s) {
  const last = new Map();
  let start = 0, best = 0;
  for (let i = 0; i < s.length; i++) {
    if (last.has(s[i]) && last.get(s[i]) >= start) start = last.get(s[i]) + 1;
    last.set(s[i], i);
    best = Math.max(best, i - start + 1);
  }
  return best;
}`],
  ["char-replacement", "Longest Repeating Character Replacement", "sliding window", "medium", "s, k",
    "You may change at most k characters of s to any uppercase letter. Return the length of the longest substring of one repeated letter you can get.",
    "1 <= len(s) <= 10^5; uppercase letters",
    [[["ABAB", 2], 4], [["AABABBA", 1], 4], [["AAAA", 0], 4]],
    `def solve(s, k):
    count, start, top, best = {}, 0, 0, 0
    for i, c in enumerate(s):
        count[c] = count.get(c, 0) + 1
        top = max(top, count[c])
        if i - start + 1 - top > k:
            count[s[start]] -= 1
            start += 1
        best = max(best, i - start + 1)
    return best`,
    `function solve(s, k) {
  const count = {};
  let start = 0, top = 0, best = 0;
  for (let i = 0; i < s.length; i++) {
    count[s[i]] = (count[s[i]] || 0) + 1;
    top = Math.max(top, count[s[i]]);
    if (i - start + 1 - top > k) count[s[start++]]--;
    best = Math.max(best, i - start + 1);
  }
  return best;
}`],
  ["min-window-substring", "Minimum Window Substring", "sliding window", "hard", "s, t",
    "Return the shortest substring of s that contains every character of t, counting duplicates, or an empty string if there is none. The answer is unique.",
    "1 <= len(s), len(t) <= 10^5",
    [[["ADOBECODEBANC", "ABC"], "BANC"], [["a", "a"], "a"], [["a", "aa"], ""]],
    `def solve(s, t):
    from collections import Counter
    need, missing = Counter(t), len(t)
    start, best = 0, None
    for i, c in enumerate(s):
        if need[c] > 0:
            missing -= 1
        need[c] -= 1
        while missing == 0:
            if best is None or i - start < best[1] - best[0]:
                best = (start, i)
            need[s[start]] += 1
            if need[s[start]] > 0:
                missing += 1
            start += 1
    return "" if best is None else s[best[0]:best[1] + 1]`,
    `function solve(s, t) {
  const need = {};
  for (const c of t) need[c] = (need[c] || 0) + 1;
  let missing = t.length, start = 0, best = null;
  for (let i = 0; i < s.length; i++) {
    if ((need[s[i]] || 0) > 0) missing--;
    need[s[i]] = (need[s[i]] || 0) - 1;
    while (missing === 0) {
      if (!best || i - start < best[1] - best[0]) best = [start, i];
      need[s[start]]++;
      if (need[s[start]] > 0) missing++;
      start++;
    }
  }
  return best ? s.slice(best[0], best[1] + 1) : "";
}`],
  ["sliding-window-max", "Sliding Window Maximum", "sliding window", "hard", "nums, k",
    "Return the maximum of every window of k consecutive values in nums, from left to right.",
    "1 <= k <= len(nums) <= 10^5",
    [[[[1, 3, -1, -3, 5, 3, 6, 7], 3], [3, 3, 5, 5, 6, 7]], [[[1], 1], [1]], [[[9, 8, 7], 2], [9, 8]]],
    `def solve(nums, k):
    from collections import deque
    q, out = deque(), []
    for i, n in enumerate(nums):
        while q and nums[q[-1]] <= n:
            q.pop()
        q.append(i)
        if q[0] <= i - k:
            q.popleft()
        if i >= k - 1:
            out.append(nums[q[0]])
    return out`,
    `function solve(nums, k) {
  const q = [], out = [];
  for (let i = 0; i < nums.length; i++) {
    while (q.length && nums[q[q.length - 1]] <= nums[i]) q.pop();
    q.push(i);
    if (q[0] <= i - k) q.shift();
    if (i >= k - 1) out.push(nums[q[0]]);
  }
  return out;
}`],
  ["valid-parentheses", "Valid Parentheses", "stack", "easy", "s",
    "s contains only the characters ()[]{}. Return true if every bracket is closed by the same type in the correct order.",
    "1 <= len(s) <= 10^4",
    [[["()[]{}"], true], [["(]"], false], [["([)]"], false], [["{[]}"], true], [["("], false]],
    `def solve(s):
    pairs, stack = {")": "(", "]": "[", "}": "{"}, []
    for c in s:
        if c in pairs:
            if not stack or stack.pop() != pairs[c]:
                return False
        else:
            stack.append(c)
    return not stack`,
    `function solve(s) {
  const pairs = { ")": "(", "]": "[", "}": "{" }, stack = [];
  for (const c of s) {
    if (pairs[c]) { if (stack.pop() !== pairs[c]) return false; }
    else stack.push(c);
  }
  return stack.length === 0;
}`],
  ["daily-temperatures", "Daily Temperatures", "stack", "medium", "temperatures",
    "For each day return how many days pass until a warmer temperature, or 0 if there is none.",
    "1 <= len(temperatures) <= 10^5",
    [[[[73, 74, 75, 71, 69, 72, 76, 73]], [1, 1, 4, 2, 1, 1, 0, 0]], [[[30, 40, 50, 60]], [1, 1, 1, 0]], [[[30, 20]], [0, 0]]],
    `def solve(temperatures):
    out, stack = [0] * len(temperatures), []
    for i, t in enumerate(temperatures):
        while stack and temperatures[stack[-1]] < t:
            j = stack.pop()
            out[j] = i - j
        stack.append(i)
    return out`,
    `function solve(temperatures) {
  const out = new Array(temperatures.length).fill(0), stack = [];
  temperatures.forEach((t, i) => {
    while (stack.length && temperatures[stack[stack.length - 1]] < t) {
      const j = stack.pop();
      out[j] = i - j;
    }
    stack.push(i);
  });
  return out;
}`],
  ["eval-rpn", "Evaluate Reverse Polish Notation", "stack", "medium", "tokens",
    "Evaluate the arithmetic expression given as a list of string tokens in reverse Polish notation. Operators are + - * /, and division truncates toward zero.",
    "1 <= len(tokens) <= 10^4",
    [[[["2", "1", "+", "3", "*"]], 9], [[["4", "13", "5", "/", "+"]], 6], [[["10", "6", "9", "3", "+", "-11", "*", "/", "*", "17", "+", "5", "+"]], 22], [[["7", "-2", "/"]], -3]],
    `def solve(tokens):
    stack = []
    for t in tokens:
        if t in "+-*/" and len(t) == 1:
            b, a = stack.pop(), stack.pop()
            stack.append(a + b if t == "+" else a - b if t == "-" else a * b if t == "*" else int(a / b))
        else:
            stack.append(int(t))
    return stack[0]`,
    `function solve(tokens) {
  const stack = [];
  for (const t of tokens) {
    if ("+-*/".includes(t) && t.length === 1) {
      const b = stack.pop(), a = stack.pop();
      stack.push(t === "+" ? a + b : t === "-" ? a - b : t === "*" ? a * b : Math.trunc(a / b));
    } else stack.push(Number(t));
  }
  return stack[0];
}`],
  ["largest-rectangle", "Largest Rectangle in Histogram", "stack", "hard", "heights",
    "Given histogram bar heights of width 1, return the area of the largest rectangle inside the histogram.",
    "1 <= len(heights) <= 10^5",
    [[[[2, 1, 5, 6, 2, 3]], 10], [[[2, 4]], 4], [[[1, 1, 1, 1]], 4]],
    `def solve(heights):
    stack, best = [], 0
    for i, h in enumerate(heights + [0]):
        while stack and heights[stack[-1]] >= h:
            height = heights[stack.pop()]
            left = stack[-1] if stack else -1
            best = max(best, height * (i - left - 1))
        stack.append(i)
    return best`,
    `function solve(heights) {
  const hs = [...heights, 0], stack = [];
  let best = 0;
  for (let i = 0; i < hs.length; i++) {
    while (stack.length && hs[stack[stack.length - 1]] >= hs[i]) {
      const height = hs[stack.pop()];
      const left = stack.length ? stack[stack.length - 1] : -1;
      best = Math.max(best, height * (i - left - 1));
    }
    stack.push(i);
  }
  return best;
}`],
  ["binary-search", "Binary Search", "binary search", "easy", "nums, target",
    "nums is sorted ascending with unique values. Return the index of target, or -1 if it is absent.",
    "1 <= len(nums) <= 10^4; must run in O(log n)",
    [[[[-1, 0, 3, 5, 9, 12], 9], 4], [[[-1, 0, 3, 5, 9, 12], 2], -1], [[[5], 5], 0]],
    `def solve(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1`,
    `function solve(nums, target) {
  let lo = 0, hi = nums.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (nums[mid] === target) return mid;
    if (nums[mid] < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}`],
  ["search-rotated", "Search in Rotated Sorted Array", "binary search", "medium", "nums, target",
    "nums was sorted ascending with unique values, then rotated at an unknown pivot. Return the index of target, or -1 if it is absent.",
    "1 <= len(nums) <= 5000; must run in O(log n)",
    [[[[4, 5, 6, 7, 0, 1, 2], 0], 4], [[[4, 5, 6, 7, 0, 1, 2], 3], -1], [[[1], 0], -1], [[[3, 1], 1], 1]],
    `def solve(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        if nums[lo] <= nums[mid]:
            if nums[lo] <= target < nums[mid]:
                hi = mid - 1
            else:
                lo = mid + 1
        elif nums[mid] < target <= nums[hi]:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1`,
    `function solve(nums, target) {
  let lo = 0, hi = nums.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (nums[mid] === target) return mid;
    if (nums[lo] <= nums[mid]) {
      if (nums[lo] <= target && target < nums[mid]) hi = mid - 1;
      else lo = mid + 1;
    } else if (nums[mid] < target && target <= nums[hi]) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}`],
  ["find-min-rotated", "Find Minimum in Rotated Sorted Array", "binary search", "medium", "nums",
    "nums was sorted ascending with unique values, then rotated. Return its minimum value.",
    "1 <= len(nums) <= 5000; must run in O(log n)",
    [[[[3, 4, 5, 1, 2]], 1], [[[4, 5, 6, 7, 0, 1, 2]], 0], [[[11, 13, 15, 17]], 11]],
    `def solve(nums):
    lo, hi = 0, len(nums) - 1
    while lo < hi:
        mid = (lo + hi) // 2
        if nums[mid] > nums[hi]:
            lo = mid + 1
        else:
            hi = mid
    return nums[lo]`,
    `function solve(nums) {
  let lo = 0, hi = nums.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (nums[mid] > nums[hi]) lo = mid + 1;
    else hi = mid;
  }
  return nums[lo];
}`],
  ["koko-bananas", "Koko Eating Bananas", "binary search", "medium", "piles, h",
    "Koko eats at most k bananas per hour from a single pile. Return the smallest integer k that lets her finish every pile within h hours.",
    "1 <= len(piles) <= 10^4; len(piles) <= h <= 10^9",
    [[[[3, 6, 7, 11], 8], 4], [[[30, 11, 23, 4, 20], 5], 30], [[[30, 11, 23, 4, 20], 6], 23]],
    `def solve(piles, h):
    lo, hi = 1, max(piles)
    while lo < hi:
        mid = (lo + hi) // 2
        if sum((p + mid - 1) // mid for p in piles) <= h:
            hi = mid
        else:
            lo = mid + 1
    return lo`,
    `function solve(piles, h) {
  let lo = 1, hi = Math.max(...piles);
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const hours = piles.reduce((sum, p) => sum + Math.ceil(p / mid), 0);
    if (hours <= h) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}`],
  ["search-matrix", "Search a 2D Matrix", "binary search", "medium", "matrix, target",
    "Each row of matrix is sorted ascending and each row starts above the previous row's last value. Return true if target is in the matrix.",
    "1 <= rows, cols <= 100",
    [[[[[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]], 3], true], [[[[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]], 13], false], [[[[1]], 1], true]],
    `def solve(matrix, target):
    cols = len(matrix[0])
    lo, hi = 0, len(matrix) * cols - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        v = matrix[mid // cols][mid % cols]
        if v == target:
            return True
        if v < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return False`,
    `function solve(matrix, target) {
  const cols = matrix[0].length;
  let lo = 0, hi = matrix.length * cols - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = matrix[Math.floor(mid / cols)][mid % cols];
    if (v === target) return true;
    if (v < target) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}`],
  ["climbing-stairs", "Climbing Stairs", "dynamic programming", "easy", "n",
    "You climb 1 or 2 steps at a time. Return the number of distinct ways to climb n steps.",
    "1 <= n <= 45",
    [[[2], 2], [[3], 3], [[1], 1], [[10], 89]],
    `def solve(n):
    a, b = 1, 1
    for _ in range(n):
        a, b = b, a + b
    return a`,
    `function solve(n) {
  let a = 1, b = 1;
  for (let i = 0; i < n; i++) [a, b] = [b, a + b];
  return a;
}`],
  ["house-robber", "House Robber", "dynamic programming", "medium", "nums",
    "Return the largest total you can take from nums without taking two adjacent values.",
    "1 <= len(nums) <= 100",
    [[[[1, 2, 3, 1]], 4], [[[2, 7, 9, 3, 1]], 12], [[[5]], 5]],
    `def solve(nums):
    take = skip = 0
    for n in nums:
        take, skip = skip + n, max(take, skip)
    return max(take, skip)`,
    `function solve(nums) {
  let take = 0, skip = 0;
  for (const n of nums) [take, skip] = [skip + n, Math.max(take, skip)];
  return Math.max(take, skip);
}`],
  ["coin-change", "Coin Change", "dynamic programming", "medium", "coins, amount",
    "Return the fewest coins needed to make amount using unlimited coins of the given denominations, or -1 if it cannot be made.",
    "1 <= len(coins) <= 12; 0 <= amount <= 10^4",
    [[[[1, 2, 5], 11], 3], [[[2], 3], -1], [[[1], 0], 0], [[[186, 419, 83, 408], 6249], 20]],
    `def solve(coins, amount):
    dp = [0] + [float("inf")] * amount
    for a in range(1, amount + 1):
        for c in coins:
            if c <= a:
                dp[a] = min(dp[a], dp[a - c] + 1)
    return -1 if dp[amount] == float("inf") else dp[amount]`,
    `function solve(coins, amount) {
  const dp = new Array(amount + 1).fill(Infinity);
  dp[0] = 0;
  for (let a = 1; a <= amount; a++)
    for (const c of coins) if (c <= a) dp[a] = Math.min(dp[a], dp[a - c] + 1);
  return dp[amount] === Infinity ? -1 : dp[amount];
}`],
  ["longest-increasing-subsequence", "Longest Increasing Subsequence", "dynamic programming", "medium", "nums",
    "Return the length of the longest strictly increasing subsequence of nums.",
    "1 <= len(nums) <= 2500",
    [[[[10, 9, 2, 5, 3, 7, 101, 18]], 4], [[[0, 1, 0, 3, 2, 3]], 4], [[[7, 7, 7, 7]], 1]],
    `def solve(nums):
    from bisect import bisect_left
    tails = []
    for n in nums:
        i = bisect_left(tails, n)
        if i == len(tails):
            tails.append(n)
        else:
            tails[i] = n
    return len(tails)`,
    `function solve(nums) {
  const tails = [];
  for (const n of nums) {
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < n) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = n;
  }
  return tails.length;
}`],
  ["word-break", "Word Break", "dynamic programming", "medium", "s, wordDict",
    "Return true if s can be split into a sequence of one or more words from wordDict. Words may be reused.",
    "1 <= len(s) <= 300",
    [[["leetcode", ["leet", "code"]], true], [["applepenapple", ["apple", "pen"]], true], [["catsandog", ["cats", "dog", "sand", "and", "cat"]], false]],
    `def solve(s, wordDict):
    words = set(wordDict)
    dp = [True] + [False] * len(s)
    for i in range(1, len(s) + 1):
        dp[i] = any(dp[j] and s[j:i] in words for j in range(i))
    return dp[len(s)]`,
    `function solve(s, wordDict) {
  const words = new Set(wordDict);
  const dp = new Array(s.length + 1).fill(false);
  dp[0] = true;
  for (let i = 1; i <= s.length; i++)
    for (let j = 0; j < i; j++)
      if (dp[j] && words.has(s.slice(j, i))) { dp[i] = true; break; }
  return dp[s.length];
}`],
  ["unique-paths", "Unique Paths", "dynamic programming", "medium", "m, n",
    "A robot moves only right or down on an m by n grid. Return the number of distinct paths from the top-left to the bottom-right cell.",
    "1 <= m, n <= 100; the answer fits in 32 bits",
    [[[3, 7], 28], [[3, 2], 3], [[1, 1], 1]],
    `def solve(m, n):
    row = [1] * n
    for _ in range(m - 1):
        for j in range(1, n):
            row[j] += row[j - 1]
    return row[-1]`,
    `function solve(m, n) {
  const row = new Array(n).fill(1);
  for (let i = 1; i < m; i++) for (let j = 1; j < n; j++) row[j] += row[j - 1];
  return row[n - 1];
}`],
  ["longest-common-subsequence", "Longest Common Subsequence", "dynamic programming", "medium", "text1, text2",
    "Return the length of the longest subsequence common to both strings.",
    "1 <= len(text1), len(text2) <= 1000",
    [[["abcde", "ace"], 3], [["abc", "abc"], 3], [["abc", "def"], 0]],
    `def solve(text1, text2):
    dp = [0] * (len(text2) + 1)
    for a in text1:
        prev = 0
        for j, b in enumerate(text2, 1):
            prev, dp[j] = dp[j], prev + 1 if a == b else max(dp[j], dp[j - 1])
    return dp[-1]`,
    `function solve(text1, text2) {
  const dp = new Array(text2.length + 1).fill(0);
  for (const a of text1) {
    let prev = 0;
    for (let j = 1; j <= text2.length; j++) {
      const keep = dp[j];
      dp[j] = a === text2[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = keep;
    }
  }
  return dp[text2.length];
}`],
  ["edit-distance", "Edit Distance", "dynamic programming", "medium", "word1, word2",
    "Return the minimum number of single-character inserts, deletes, or replacements needed to turn word1 into word2.",
    "0 <= len(word1), len(word2) <= 500",
    [[["horse", "ros"], 3], [["intention", "execution"], 5], [["", "abc"], 3]],
    `def solve(word1, word2):
    dp = list(range(len(word2) + 1))
    for i, a in enumerate(word1, 1):
        prev, dp[0] = dp[0], i
        for j, b in enumerate(word2, 1):
            prev, dp[j] = dp[j], prev if a == b else 1 + min(prev, dp[j], dp[j - 1])
    return dp[-1]`,
    `function solve(word1, word2) {
  const dp = Array.from({ length: word2.length + 1 }, (_, j) => j);
  for (let i = 1; i <= word1.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= word2.length; j++) {
      const keep = dp[j];
      dp[j] = word1[i - 1] === word2[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = keep;
    }
  }
  return dp[word2.length];
}`],
  ["palindromic-substrings", "Palindromic Substrings", "dynamic programming", "medium", "s",
    "Return how many substrings of s are palindromes. Substrings at different positions count separately.",
    "1 <= len(s) <= 1000",
    [[["abc"], 3], [["aaa"], 6], [["abba"], 6]],
    `def solve(s):
    total = 0
    for center in range(2 * len(s) - 1):
        lo, hi = center // 2, (center + 1) // 2
        while lo >= 0 and hi < len(s) and s[lo] == s[hi]:
            total += 1
            lo -= 1
            hi += 1
    return total`,
    `function solve(s) {
  let total = 0;
  for (let center = 0; center < 2 * s.length - 1; center++) {
    let lo = center >> 1, hi = (center + 1) >> 1;
    while (lo >= 0 && hi < s.length && s[lo] === s[hi]) { total++; lo--; hi++; }
  }
  return total;
}`],
  ["decode-ways", "Decode Ways", "dynamic programming", "medium", "s",
    "Letters A-Z are encoded as 1-26. Return the number of ways to decode the digit string s, or 0 if it cannot be decoded.",
    "1 <= len(s) <= 100; digits only",
    [[["12"], 2], [["226"], 3], [["06"], 0], [["11106"], 2]],
    `def solve(s):
    prev, cur = 1, 1 if s[0] != "0" else 0
    for i in range(1, len(s)):
        nxt = cur if s[i] != "0" else 0
        if 10 <= int(s[i - 1:i + 1]) <= 26:
            nxt += prev
        prev, cur = cur, nxt
    return cur`,
    `function solve(s) {
  let prev = 1, cur = s[0] !== "0" ? 1 : 0;
  for (let i = 1; i < s.length; i++) {
    let next = s[i] !== "0" ? cur : 0;
    const two = Number(s.slice(i - 1, i + 1));
    if (two >= 10 && two <= 26) next += prev;
    prev = cur;
    cur = next;
  }
  return cur;
}`],
  ["partition-equal-subset", "Partition Equal Subset Sum", "dynamic programming", "medium", "nums",
    "Return true if nums can be split into two subsets with equal sums.",
    "1 <= len(nums) <= 200; 1 <= nums[i] <= 100",
    [[[[1, 5, 11, 5]], true], [[[1, 2, 3, 5]], false], [[[2, 2]], true]],
    `def solve(nums):
    total = sum(nums)
    if total % 2:
        return False
    reach = {0}
    for n in nums:
        reach |= {r + n for r in reach}
    return total // 2 in reach`,
    `function solve(nums) {
  const total = nums.reduce((a, b) => a + b, 0);
  if (total % 2) return false;
  const half = total / 2, dp = new Array(half + 1).fill(false);
  dp[0] = true;
  for (const n of nums) for (let s = half; s >= n; s--) dp[s] = dp[s] || dp[s - n];
  return dp[half];
}`],
  ["min-path-sum", "Minimum Path Sum", "dynamic programming", "medium", "grid",
    "Moving only right or down, return the smallest sum of values on a path from the top-left to the bottom-right cell of grid.",
    "1 <= rows, cols <= 200",
    [[[[[1, 3, 1], [1, 5, 1], [4, 2, 1]]], 7], [[[[1, 2, 3], [4, 5, 6]]], 12], [[[[5]]], 5]],
    `def solve(grid):
    row = [float("inf")] * len(grid[0])
    row[0] = 0
    for line in grid:
        row[0] += line[0]
        for j in range(1, len(line)):
            row[j] = min(row[j], row[j - 1]) + line[j]
    return row[-1]`,
    `function solve(grid) {
  const row = new Array(grid[0].length).fill(Infinity);
  row[0] = 0;
  for (const line of grid) {
    row[0] += line[0];
    for (let j = 1; j < line.length; j++) row[j] = Math.min(row[j], row[j - 1]) + line[j];
  }
  return row[row.length - 1];
}`],
  ["number-of-islands", "Number of Islands", "graphs", "medium", "grid",
    "grid holds 1 for land and 0 for water. Return the number of islands, where land cells joined horizontally or vertically form one island.",
    "1 <= rows, cols <= 300",
    [[[[[1, 1, 1, 1, 0], [1, 1, 0, 1, 0], [1, 1, 0, 0, 0], [0, 0, 0, 0, 0]]], 1], [[[[1, 1, 0, 0, 0], [1, 1, 0, 0, 0], [0, 0, 1, 0, 0], [0, 0, 0, 1, 1]]], 3], [[[[0]]], 0]],
    `def solve(grid):
    grid = [row[:] for row in grid]
    count = 0
    for r in range(len(grid)):
        for c in range(len(grid[0])):
            if grid[r][c] == 1:
                count += 1
                stack = [(r, c)]
                grid[r][c] = 0
                while stack:
                    y, x = stack.pop()
                    for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                        if 0 <= ny < len(grid) and 0 <= nx < len(grid[0]) and grid[ny][nx] == 1:
                            grid[ny][nx] = 0
                            stack.append((ny, nx))
    return count`,
    `function solve(grid) {
  grid = grid.map((row) => [...row]);
  let count = 0;
  for (let r = 0; r < grid.length; r++)
    for (let c = 0; c < grid[0].length; c++) {
      if (grid[r][c] !== 1) continue;
      count++;
      const stack = [[r, c]];
      grid[r][c] = 0;
      while (stack.length) {
        const [y, x] = stack.pop();
        for (const [ny, nx] of [[y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]])
          if (grid[ny] && grid[ny][nx] === 1) { grid[ny][nx] = 0; stack.push([ny, nx]); }
      }
    }
  return count;
}`],
  ["course-schedule", "Course Schedule", "graphs", "medium", "numCourses, prerequisites",
    "Each pair [a, b] means course b must be taken before course a. Return true if all numCourses courses can be finished.",
    "1 <= numCourses <= 2000",
    [[[2, [[1, 0]]], true], [[2, [[1, 0], [0, 1]]], false], [[4, [[1, 0], [2, 1], [3, 2], [1, 3]]], false], [[3, []], true]],
    `def solve(numCourses, prerequisites):
    after = [[] for _ in range(numCourses)]
    need = [0] * numCourses
    for a, b in prerequisites:
        after[b].append(a)
        need[a] += 1
    ready = [c for c in range(numCourses) if need[c] == 0]
    done = 0
    while ready:
        c = ready.pop()
        done += 1
        for nxt in after[c]:
            need[nxt] -= 1
            if need[nxt] == 0:
                ready.append(nxt)
    return done == numCourses`,
    `function solve(numCourses, prerequisites) {
  const after = Array.from({ length: numCourses }, () => []);
  const need = new Array(numCourses).fill(0);
  for (const [a, b] of prerequisites) { after[b].push(a); need[a]++; }
  const ready = [];
  need.forEach((n, c) => { if (n === 0) ready.push(c); });
  let done = 0;
  while (ready.length) {
    const c = ready.pop();
    done++;
    for (const next of after[c]) if (--need[next] === 0) ready.push(next);
  }
  return done === numCourses;
}`],
  ["rotting-oranges", "Rotting Oranges", "graphs", "medium", "grid",
    "grid holds 0 for empty, 1 for a fresh orange, and 2 for a rotten one. Each minute, fresh oranges next to a rotten one (up, down, left, right) rot. Return the minutes until no fresh orange is left, or -1 if that never happens.",
    "1 <= rows, cols <= 10",
    [[[[[2, 1, 1], [1, 1, 0], [0, 1, 1]]], 4], [[[[2, 1, 1], [0, 1, 1], [1, 0, 1]]], -1], [[[[0, 2]]], 0]],
    `def solve(grid):
    grid = [row[:] for row in grid]
    rotten = [(r, c) for r in range(len(grid)) for c in range(len(grid[0])) if grid[r][c] == 2]
    fresh = sum(row.count(1) for row in grid)
    minutes = 0
    while rotten and fresh:
        nxt = []
        for y, x in rotten:
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < len(grid) and 0 <= nx < len(grid[0]) and grid[ny][nx] == 1:
                    grid[ny][nx] = 2
                    fresh -= 1
                    nxt.append((ny, nx))
        rotten = nxt
        minutes += 1
    return -1 if fresh else minutes`,
    `function solve(grid) {
  grid = grid.map((row) => [...row]);
  let rotten = [], fresh = 0, minutes = 0;
  grid.forEach((row, r) => row.forEach((v, c) => {
    if (v === 2) rotten.push([r, c]);
    if (v === 1) fresh++;
  }));
  while (rotten.length && fresh) {
    const next = [];
    for (const [y, x] of rotten)
      for (const [ny, nx] of [[y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]])
        if (grid[ny] && grid[ny][nx] === 1) { grid[ny][nx] = 2; fresh--; next.push([ny, nx]); }
    rotten = next;
    minutes++;
  }
  return fresh ? -1 : minutes;
}`],
  ["network-delay", "Network Delay Time", "graphs", "medium", "times, n, k",
    "times holds directed edges [u, v, w] between nodes 1..n, where w is travel time. A signal starts at node k. Return the time for every node to receive it, or -1 if some node never does.",
    "1 <= n <= 100; 1 <= len(times) <= 6000",
    [[[[[2, 1, 1], [2, 3, 1], [3, 4, 1]], 4, 2], 2], [[[[1, 2, 1]], 2, 1], 1], [[[[1, 2, 1]], 2, 2], -1]],
    `def solve(times, n, k):
    import heapq
    edges = {}
    for u, v, w in times:
        edges.setdefault(u, []).append((v, w))
    dist, heap = {}, [(0, k)]
    while heap:
        d, u = heapq.heappop(heap)
        if u in dist:
            continue
        dist[u] = d
        for v, w in edges.get(u, []):
            if v not in dist:
                heapq.heappush(heap, (d + w, v))
    return max(dist.values()) if len(dist) == n else -1`,
    `function solve(times, n, k) {
  const dist = new Array(n + 1).fill(Infinity);
  dist[k] = 0;
  for (let i = 0; i < n; i++)
    for (const [u, v, w] of times) if (dist[u] + w < dist[v]) dist[v] = dist[u] + w;
  const worst = Math.max(...dist.slice(1));
  return worst === Infinity ? -1 : worst;
}`],
  ["word-search", "Word Search", "backtracking", "medium", "board, word",
    "board is a grid of single-letter strings. Return true if word can be spelled by a path of horizontally or vertically adjacent cells, using each cell at most once.",
    "1 <= rows, cols <= 6; 1 <= len(word) <= 15",
    [[[[["A", "B", "C", "E"], ["S", "F", "C", "S"], ["A", "D", "E", "E"]], "ABCCED"], true], [[[["A", "B", "C", "E"], ["S", "F", "C", "S"], ["A", "D", "E", "E"]], "SEE"], true], [[[["A", "B", "C", "E"], ["S", "F", "C", "S"], ["A", "D", "E", "E"]], "ABCB"], false]],
    `def solve(board, word):
    rows, cols = len(board), len(board[0])
    used = set()

    def walk(r, c, i):
        if i == len(word):
            return True
        if not (0 <= r < rows and 0 <= c < cols) or (r, c) in used or board[r][c] != word[i]:
            return False
        used.add((r, c))
        found = any(walk(r + dr, c + dc, i + 1) for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        used.discard((r, c))
        return found

    return any(walk(r, c, 0) for r in range(rows) for c in range(cols))`,
    `function solve(board, word) {
  const used = new Set();
  const walk = (r, c, i) => {
    if (i === word.length) return true;
    const key = r + "," + c;
    if (!board[r] || board[r][c] !== word[i] || used.has(key)) return false;
    used.add(key);
    const found = walk(r + 1, c, i + 1) || walk(r - 1, c, i + 1) || walk(r, c + 1, i + 1) || walk(r, c - 1, i + 1);
    used.delete(key);
    return found;
  };
  for (let r = 0; r < board.length; r++)
    for (let c = 0; c < board[0].length; c++) if (walk(r, c, 0)) return true;
  return false;
}`],
  ["subsets", "Subsets", "backtracking", "medium", "nums",
    "nums holds unique values. Return every subset, including the empty one, in any order.",
    "1 <= len(nums) <= 10",
    [[[[1, 2, 3]], [[], [1], [2], [1, 2], [3], [1, 3], [2, 3], [1, 2, 3]]], [[[0]], [[], [0]]]],
    `def solve(nums):
    out = [[]]
    for n in nums:
        out += [s + [n] for s in out]
    return out`,
    `function solve(nums) {
  let out = [[]];
  for (const n of nums) out = out.concat(out.map((s) => [...s, n]));
  return out;
}`, "nested-unordered"],
  ["permutations", "Permutations", "backtracking", "medium", "nums",
    "nums holds unique values. Return every permutation, in any order.",
    "1 <= len(nums) <= 6",
    [[[[1, 2, 3]], [[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 1, 2], [3, 2, 1]]], [[[0, 1]], [[0, 1], [1, 0]]], [[[1]], [[1]]]],
    `def solve(nums):
    from itertools import permutations
    return [list(p) for p in permutations(nums)]`,
    `function solve(nums) {
  if (nums.length <= 1) return [nums];
  const out = [];
  nums.forEach((n, i) => {
    for (const rest of solve([...nums.slice(0, i), ...nums.slice(i + 1)])) out.push([n, ...rest]);
  });
  return out;
}`, "unordered"],
  ["combination-sum", "Combination Sum", "backtracking", "medium", "candidates, target",
    "candidates holds unique positive values, each usable any number of times. Return every unique combination that sums to target, in any order.",
    "1 <= len(candidates) <= 30; 1 <= target <= 40",
    [[[[2, 3, 6, 7], 7], [[2, 2, 3], [7]]], [[[2, 3, 5], 8], [[2, 2, 2, 2], [2, 3, 3], [3, 5]]], [[[2], 1], []]],
    `def solve(candidates, target):
    out = []

    def walk(start, left, path):
        if left == 0:
            out.append(path)
            return
        for i in range(start, len(candidates)):
            if candidates[i] <= left:
                walk(i, left - candidates[i], path + [candidates[i]])

    walk(0, target, [])
    return out`,
    `function solve(candidates, target) {
  const out = [];
  const walk = (start, left, path) => {
    if (left === 0) { out.push(path); return; }
    for (let i = start; i < candidates.length; i++)
      if (candidates[i] <= left) walk(i, left - candidates[i], [...path, candidates[i]]);
  };
  walk(0, target, []);
  return out;
}`, "nested-unordered"],
  ["generate-parentheses", "Generate Parentheses", "backtracking", "medium", "n",
    "Return every string of n pairs of well-formed parentheses, in any order.",
    "1 <= n <= 8",
    [[[3], ["((()))", "(()())", "(())()", "()(())", "()()()"]], [[1], ["()"]]],
    `def solve(n):
    out = []

    def walk(s, opened, closed):
        if len(s) == 2 * n:
            out.append(s)
            return
        if opened < n:
            walk(s + "(", opened + 1, closed)
        if closed < opened:
            walk(s + ")", opened, closed + 1)

    walk("", 0, 0)
    return out`,
    `function solve(n) {
  const out = [];
  const walk = (s, opened, closed) => {
    if (s.length === 2 * n) { out.push(s); return; }
    if (opened < n) walk(s + "(", opened + 1, closed);
    if (closed < opened) walk(s + ")", opened, closed + 1);
  };
  walk("", 0, 0);
  return out;
}`, "unordered"],
  ["n-queens-count", "N-Queens II", "backtracking", "hard", "n",
    "Return the number of ways to place n queens on an n by n board so that no two attack each other.",
    "1 <= n <= 9",
    [[[4], 2], [[1], 1], [[6], 4], [[8], 92]],
    `def solve(n):
    cols, d1, d2 = set(), set(), set()

    def place(r):
        if r == n:
            return 1
        total = 0
        for c in range(n):
            if c in cols or r - c in d1 or r + c in d2:
                continue
            cols.add(c); d1.add(r - c); d2.add(r + c)
            total += place(r + 1)
            cols.discard(c); d1.discard(r - c); d2.discard(r + c)
        return total

    return place(0)`,
    `function solve(n) {
  const cols = new Set(), d1 = new Set(), d2 = new Set();
  const place = (r) => {
    if (r === n) return 1;
    let total = 0;
    for (let c = 0; c < n; c++) {
      if (cols.has(c) || d1.has(r - c) || d2.has(r + c)) continue;
      cols.add(c); d1.add(r - c); d2.add(r + c);
      total += place(r + 1);
      cols.delete(c); d1.delete(r - c); d2.delete(r + c);
    }
    return total;
  };
  return place(0);
}`],
  ["merge-intervals", "Merge Intervals", "intervals", "medium", "intervals",
    "Merge every pair of overlapping [start, end] intervals and return the result sorted by start. Intervals that touch at an endpoint overlap.",
    "1 <= len(intervals) <= 10^4",
    [[[[[1, 3], [2, 6], [8, 10], [15, 18]]], [[1, 6], [8, 10], [15, 18]]], [[[[1, 4], [4, 5]]], [[1, 5]]], [[[[4, 7], [1, 4]]], [[1, 7]]]],
    `def solve(intervals):
    out = []
    for s, e in sorted(intervals):
        if out and s <= out[-1][1]:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return out`,
    `function solve(intervals) {
  const out = [];
  for (const [s, e] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}`],
  ["insert-interval", "Insert Interval", "intervals", "medium", "intervals, newInterval",
    "intervals is sorted by start and has no overlaps. Insert newInterval, merging where needed, and return the sorted result.",
    "0 <= len(intervals) <= 10^4",
    [[[[[1, 3], [6, 9]], [2, 5]], [[1, 5], [6, 9]]], [[[[1, 2], [3, 5], [6, 7], [8, 10], [12, 16]], [4, 8]], [[1, 2], [3, 10], [12, 16]]], [[[], [5, 7]], [[5, 7]]]],
    `def solve(intervals, newInterval):
    s, e = newInterval
    left = [i for i in intervals if i[1] < s]
    right = [i for i in intervals if i[0] > e]
    for a, b in intervals:
        if not (b < s or a > e):
            s, e = min(s, a), max(e, b)
    return left + [[s, e]] + right`,
    `function solve(intervals, newInterval) {
  let [s, e] = newInterval;
  const left = intervals.filter((i) => i[1] < s);
  const right = intervals.filter((i) => i[0] > e);
  for (const [a, b] of intervals)
    if (!(b < s || a > e)) { s = Math.min(s, a); e = Math.max(e, b); }
  return [...left, [s, e], ...right];
}`],
  ["non-overlapping-intervals", "Non-overlapping Intervals", "intervals", "medium", "intervals",
    "Return the fewest intervals to remove so that the rest do not overlap. Intervals that only touch at an endpoint do not overlap.",
    "1 <= len(intervals) <= 10^5",
    [[[[[1, 2], [2, 3], [3, 4], [1, 3]]], 1], [[[[1, 2], [1, 2], [1, 2]]], 2], [[[[1, 2], [2, 3]]], 0]],
    `def solve(intervals):
    end, kept = float("-inf"), 0
    for s, e in sorted(intervals, key=lambda i: i[1]):
        if s >= end:
            kept += 1
            end = e
    return len(intervals) - kept`,
    `function solve(intervals) {
  let end = -Infinity, kept = 0;
  for (const [s, e] of [...intervals].sort((a, b) => a[1] - b[1]))
    if (s >= end) { kept++; end = e; }
  return intervals.length - kept;
}`],
  ["meeting-rooms", "Meeting Rooms II", "intervals", "medium", "intervals",
    "Each [start, end] is a meeting. Return the fewest rooms needed to hold them all. A meeting may start when another ends.",
    "1 <= len(intervals) <= 10^4",
    [[[[[0, 30], [5, 10], [15, 20]]], 2], [[[[7, 10], [2, 4]]], 1], [[[[1, 5], [5, 9], [2, 6]]], 2]],
    `def solve(intervals):
    events = sorted([(s, 1) for s, _ in intervals] + [(e, -1) for _, e in intervals])
    rooms = best = 0
    for _, delta in events:
        rooms += delta
        best = max(best, rooms)
    return best`,
    `function solve(intervals) {
  const events = [];
  for (const [s, e] of intervals) events.push([s, 1], [e, -1]);
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let rooms = 0, best = 0;
  for (const [, delta] of events) { rooms += delta; best = Math.max(best, rooms); }
  return best;
}`],
  ["kth-largest", "Kth Largest Element in an Array", "heap", "medium", "nums, k",
    "Return the kth largest value in nums, counting duplicates.",
    "1 <= k <= len(nums) <= 10^5",
    [[[[3, 2, 1, 5, 6, 4], 2], 5], [[[3, 2, 3, 1, 2, 4, 5, 5, 6], 4], 4], [[[1], 1], 1]],
    `def solve(nums, k):
    import heapq
    return heapq.nlargest(k, nums)[-1]`,
    `function solve(nums, k) {
  return [...nums].sort((a, b) => b - a)[k - 1];
}`],
  ["jump-game", "Jump Game", "greedy", "medium", "nums",
    "Starting at index 0, nums[i] is the longest jump allowed from index i. Return true if the last index can be reached.",
    "1 <= len(nums) <= 10^4",
    [[[[2, 3, 1, 1, 4]], true], [[[3, 2, 1, 0, 4]], false], [[[0]], true]],
    `def solve(nums):
    reach = 0
    for i, n in enumerate(nums):
        if i > reach:
            return False
        reach = max(reach, i + n)
    return True`,
    `function solve(nums) {
  let reach = 0;
  for (let i = 0; i < nums.length; i++) {
    if (i > reach) return false;
    reach = Math.max(reach, i + nums[i]);
  }
  return true;
}`],
  ["gas-station", "Gas Station", "greedy", "medium", "gas, cost",
    "Stations sit on a circle. gas[i] is the fuel at station i and cost[i] is the fuel to reach station i + 1. Return the start index for a full clockwise lap on an empty tank, or -1 if none exists. The answer is unique.",
    "1 <= len(gas) <= 10^5",
    [[[[1, 2, 3, 4, 5], [3, 4, 5, 1, 2]], 3], [[[2, 3, 4], [3, 4, 3]], -1], [[[5], [4]], 0]],
    `def solve(gas, cost):
    if sum(gas) < sum(cost):
        return -1
    start = tank = 0
    for i in range(len(gas)):
        tank += gas[i] - cost[i]
        if tank < 0:
            start, tank = i + 1, 0
    return start`,
    `function solve(gas, cost) {
  let total = 0, tank = 0, start = 0;
  for (let i = 0; i < gas.length; i++) {
    total += gas[i] - cost[i];
    tank += gas[i] - cost[i];
    if (tank < 0) { start = i + 1; tank = 0; }
  }
  return total < 0 ? -1 : start;
}`],
  ["single-number", "Single Number", "bit manipulation", "easy", "nums",
    "Every value in nums appears twice except one. Return that one.",
    "1 <= len(nums) <= 3 * 10^4",
    [[[[2, 2, 1]], 1], [[[4, 1, 2, 1, 2]], 4], [[[-7]], -7]],
    `def solve(nums):
    out = 0
    for n in nums:
        out ^= n
    return out`,
    `function solve(nums) {
  return nums.reduce((a, b) => a ^ b, 0);
}`],
  ["counting-bits", "Counting Bits", "bit manipulation", "easy", "n",
    "Return an array of length n + 1 where element i is the number of 1 bits in i.",
    "0 <= n <= 10^5",
    [[[2], [0, 1, 1]], [[5], [0, 1, 1, 2, 1, 2]], [[0], [0]]],
    `def solve(n):
    out = [0] * (n + 1)
    for i in range(1, n + 1):
        out[i] = out[i >> 1] + (i & 1)
    return out`,
    `function solve(n) {
  const out = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) out[i] = out[i >> 1] + (i & 1);
  return out;
}`],
  ["spiral-matrix", "Spiral Matrix", "matrix", "medium", "matrix",
    "Return every value of matrix in clockwise spiral order, starting at the top-left.",
    "1 <= rows, cols <= 10",
    [[[[[1, 2, 3], [4, 5, 6], [7, 8, 9]]], [1, 2, 3, 6, 9, 8, 7, 4, 5]], [[[[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12]]], [1, 2, 3, 4, 8, 12, 11, 10, 9, 5, 6, 7]], [[[[7]]], [7]]],
    `def solve(matrix):
    rows, out = [row[:] for row in matrix], []
    while rows:
        out += rows.pop(0)
        rows = [list(r) for r in zip(*rows)][::-1]
    return out`,
    `function solve(matrix) {
  const out = [];
  let top = 0, bottom = matrix.length - 1, left = 0, right = matrix[0].length - 1;
  while (top <= bottom && left <= right) {
    for (let c = left; c <= right; c++) out.push(matrix[top][c]);
    for (let r = top + 1; r <= bottom; r++) out.push(matrix[r][right]);
    if (top < bottom) for (let c = right - 1; c >= left; c--) out.push(matrix[bottom][c]);
    if (left < right) for (let r = bottom - 1; r > top; r--) out.push(matrix[r][left]);
    top++; bottom--; left++; right--;
  }
  return out;
}`],
  ["roman-to-integer", "Roman to Integer", "strings", "easy", "s",
    "Return the integer value of the Roman numeral s.",
    "1 <= len(s) <= 15; 1 <= value <= 3999",
    [[["III"], 3], [["LVIII"], 58], [["MCMXCIV"], 1994]],
    `def solve(s):
    values = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100, "D": 500, "M": 1000}
    total = 0
    for i, c in enumerate(s):
        v = values[c]
        total += -v if i + 1 < len(s) and values[s[i + 1]] > v else v
    return total`,
    `function solve(s) {
  const values = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = values[s[i]];
    total += i + 1 < s.length && values[s[i + 1]] > v ? -v : v;
  }
  return total;
}`]
];

export const BENCHMARK_PROBLEMS: BenchmarkProblem[] = ROWS.map(
  ([id, title, topic, difficulty, params, statement, constraints, cases, python, javascript, compare]) => ({
    id,
    title,
    topic,
    difficulty,
    params: params.split(",").map((name) => name.trim()),
    statement,
    constraints,
    compare: compare ?? "exact",
    cases: cases.map(([args, expected]) => ({ args, expected })),
    reference: { python, javascript }
  })
);
