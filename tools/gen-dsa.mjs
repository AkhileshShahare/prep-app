// Generates content/dsa-cards.json from the data below and the pattern notes.
import fs from 'node:fs';

const problems = JSON.parse(fs.readFileSync('content/problems.json', 'utf8')).problems;
const bySlugTitle = new Map(problems.map((p) => [p.title, p]));

// [title, brute force, pattern + key step, complexity, [key points]]
const D = [
  ['Contains Duplicate', 'Compare every pair: O(n^2).', 'Hash set of seen values; return true at the first repeat.', 'O(n) time, O(n) space', ['Hash set', 'Stop at the first repeat', 'Alternative: sort first, O(n log n) time but O(1) extra space']],
  ['Valid Anagram', 'Sort both strings and compare: O(n log n).', 'Count characters (26-array or map) and compare the counts.', 'O(n) time, O(1) space for 26 letters', ['Character counts', 'Different lengths means false', 'Unicode input needs a map']],
  ['Two Sum', 'Check every pair: O(n^2).', 'Map of value to index; for each x look up target - x in one pass.', 'O(n) time, O(n) space', ['Map value to index', 'Look up the complement before inserting x', 'If sorted, two pointers gives O(1) space']],
  ['Group Anagrams', 'Compare each word against every existing group.', 'Canonical key per word (sorted letters or 26-count tuple); map key to list.', 'O(n * k) with count key, O(n * k log k) with sorted key', ['Canonical key', 'Map key to list of words', 'Count key avoids sorting each word']],
  ['Top K Frequent Elements', 'Count, then sort all by frequency: O(n log n).', 'Count with a map, then bucket by frequency (or keep a min-heap of size k).', 'Buckets O(n); heap O(n log k)', ['Frequency map', 'Bucket index = frequency', 'Heap of size k is better when k is small or data streams']],
  ['Encode and Decode Strings', 'Join with a delimiter: breaks if the data contains the delimiter.', 'Length-prefix every string, for example 4#abcd, then read length and slice.', 'O(n) time and space', ['Length prefix, not a plain delimiter', 'Decode: read number up to #, then slice that many characters', 'Works for any characters; same idea as message framing']],
  ['Product of Array Except Self', 'For each i multiply all others: O(n^2). Division fails on zeros.', 'Prefix products left to right, then suffix products right to left into the output.', 'O(n) time, O(1) extra space besides the output', ['Prefix pass', 'Suffix pass with a running variable', 'No division, so zeros are safe']],
  ['Valid Sudoku', 'Re-scan the row, column and box for every cell.', 'Three sets of sets: rows, columns, boxes with box id (r // 3, c // 3); single pass.', 'O(81) = O(1)', ['Row, column and box sets', 'Box index (r // 3, c // 3)', 'Skip empty cells; false on first duplicate']],
  ['Longest Consecutive Sequence', 'Sort first: O(n log n), or scan up from every number.', 'Put all numbers in a set; only start counting at x where x - 1 is absent.', 'O(n) time, O(n) space', ['Hash set', 'Start only at sequence starts (x - 1 not in set)', 'Each number is visited once overall']],

  ['Valid Palindrome', 'Build a cleaned, reversed copy and compare: O(n) extra space.', 'Two pointers from both ends, skip non-alphanumerics, compare lowercase.', 'O(n) time, O(1) space', ['Pointers from both ends', 'Skip non-alphanumeric characters', 'Compare case-insensitively']],
  ['Two Sum II Input Array Is Sorted', 'Check pairs, or use a map with O(n) space.', 'Left and right pointers: sum too big moves right down, too small moves left up.', 'O(n) time, O(1) space', ['Uses the sorted order', 'Move the pointer that fixes the sum', 'No extra memory']],
  ['3Sum', 'Check every triple: O(n^3).', 'Sort, fix i, run two pointers on the rest, skip duplicates.', 'O(n^2) time', ['Sort first', 'Fix i then two pointers', 'Skip duplicates for i, left and right']],
  ['Container With Most Water', 'Check all pairs: O(n^2).', 'Left and right pointers; area = min(heights) * width; always move the shorter side.', 'O(n) time, O(1) space', ['Start with widest container', 'Move the shorter side', 'Moving the taller side cannot increase the area']],
  ['Trapping Rain Water', 'For each bar scan for the max on both sides: O(n^2).', 'Water at i = min(maxLeft, maxRight) - height; two pointers keep running maxima and process the smaller side.', 'O(n) time, O(1) space with pointers', ['Water level is the lower of the two maxima', 'Two pointers with running maxima', 'Alternatives: prefix and suffix max arrays, or a monotonic stack']],

  ['Best Time to Buy And Sell Stock', 'Try every buy and sell pair: O(n^2).', 'Track the minimum price so far; best profit = price - min.', 'O(n) time, O(1) space', ['Running minimum', 'Profit at each day is price minus min', 'One pass']],
  ['Longest Substring Without Repeating Characters', 'Check every substring: O(n^2) or worse.', 'Sliding window with a map char to last index; move left past the previous occurrence.', 'O(n) time', ['Variable window', 'Map char to last seen index', 'Left only moves forward']],
  ['Longest Repeating Character Replacement', 'Check every substring for validity.', 'Window is valid while length - maxFreq <= k; expand right, shrink left when invalid.', 'O(n) time, O(26) space', ['Valid if length - maxFreq <= k', 'maxFreq never needs to decrease for the answer to stay correct', 'Track counts of letters in the window']],
  ['Permutation In String', 'Sort or count every substring: O(n * m).', 'Fixed-size window of len(s1); compare counts, or keep a matches counter.', 'O(n) time, O(26) space', ['Fixed window size', 'Slide: add right, remove left', 'Compare counts or maintain a matches counter']],
  ['Minimum Window Substring', 'Check every substring: O(n^2) or worse.', 'Need counts and have counts; expand right until valid, then shrink left while still valid, record the smallest.', 'O(n) time', ['Need vs have counts', 'Expand until valid, shrink while valid', 'Record the best window during the shrink']],
  ['Sliding Window Maximum', 'Take the max of every window: O(n * k).', 'Monotonic decreasing deque of indexes; front is the max; drop indexes outside the window.', 'O(n) time, O(k) space', ['Deque stores indexes', 'Pop smaller values from the back before pushing', 'Pop the front if it left the window']],

  ['Binary Search', 'Linear scan: O(n).', 'Halve the range with a fixed invariant; mid = l + (r - l) // 2.', 'O(log n)', ['Sorted input', 'Pick one loop invariant and stick to it', 'Watch off-by-one and infinite loops']],
  ['Search a 2D Matrix', 'Scan every cell: O(m * n).', 'Treat the matrix as one sorted array: row = i // cols, col = i % cols.', 'O(log(m * n))', ['Flatten logically', 'Index maths: i // cols, i % cols', 'Or binary search the row then the column']],
  ['Koko Eating Bananas', 'Try every speed from 1 up: O(n * max).', 'Binary search on the answer k; k works if sum(ceil(p / k)) <= h; find the smallest k that works.', 'O(n log max)', ['Search the answer space', 'Monotonic feasibility check', 'Smallest feasible k']],
  ['Find Minimum In Rotated Sorted Array', 'Linear scan: O(n).', 'Compare mid with the right end; the minimum is in the unsorted half.', 'O(log n)', ['Compare mid with right', 'Shrink toward the unsorted half', 'Already sorted range: left is the minimum']],
  ['Search In Rotated Sorted Array', 'Linear scan: O(n).', 'One half is always sorted; check whether the target lies in the sorted half, else go the other way.', 'O(log n)', ['Find the sorted half', 'Range check on that half', 'Otherwise search the other half']],
  ['Time Based Key Value Store', 'Scan all entries for the key.', 'Per key keep (timestamp, value) in increasing order; binary search for the latest timestamp <= query.', 'set O(1), get O(log n)', ['Map key to a list', 'Timestamps arrive increasing', 'Binary search for the floor']],
  ['Median of Two Sorted Arrays', 'Merge both arrays: O(m + n).', 'Binary search the partition on the smaller array so that max(left) <= min(right) and both sides hold half the elements.', 'O(log(min(m, n)))', ['Binary search on the smaller array', 'Partition both arrays', 'Check cross conditions on the borders']],

  ['Reverse Linked List', 'Copy values to an array and rebuild: O(n) space.', 'Iterate with prev, curr, next and flip curr.next = prev.', 'O(n) time, O(1) space; recursive O(n) stack', ['prev, curr, next', 'Flip the pointer before advancing', 'Return prev']],
  ['Merge Two Sorted Lists', 'Collect all values and sort.', 'Dummy head and a tail pointer; attach the smaller node each step; append the leftover list.', 'O(m + n) time, O(1) space', ['Dummy head', 'Compare heads, attach the smaller', 'Append the remaining list']],
  ['Linked List Cycle', 'Store visited nodes in a set: O(n) space.', 'Floyd: slow moves 1, fast moves 2; they meet if there is a cycle.', 'O(n) time, O(1) space', ['Two speeds', 'Meeting means a cycle', 'Fast reaching null means no cycle']],
  ['Reorder List', 'Copy nodes into an array and rebuild.', 'Find the middle with slow/fast, reverse the second half, interleave the two halves.', 'O(n) time, O(1) space', ['Find the middle', 'Reverse the second half', 'Interleave']],
  ['Remove Nth Node From End of List', 'Two passes: count the length, then remove.', 'Dummy head; advance fast n steps, then move both until fast hits the end; slow.next is removed.', 'O(n) time, O(1) space', ['Dummy head handles removing the head', 'Gap of n between the pointers', 'Remove slow.next']],
  ['Copy List With Random Pointer', 'Hard without a map.', 'Map old node to new node over two passes, or interleave copies in place for O(1) space.', 'O(n) time, O(n) or O(1) space', ['Old to new map', 'First pass create, second pass link next and random', 'In-place interleave variant for O(1) space']],
  ['Add Two Numbers', 'Convert to integers: overflows for long lists.', 'Walk both lists adding digits with a carry; continue while either list or the carry remains.', 'O(max(m, n)) time', ['Digit sum plus carry', 'Loop until both lists and the carry are done', 'Dummy head for the result']],
  ['Find The Duplicate Number', 'Set (O(n) space) or sort (modifies the array).', 'Treat values as next pointers; Floyd cycle detection; the cycle entry is the duplicate.', 'O(n) time, O(1) space, array untouched', ['Index to value is a next pointer', 'A cycle exists by the pigeonhole principle', 'Phase 2 finds the entry point']],
  ['LRU Cache', 'Keep a list and scan it: O(n) per operation.', 'Hash map from key to node plus a doubly linked list ordered by recency; move to front on access, evict the tail.', 'O(1) get and put', ['Hash map plus doubly linked list', 'Move to the front on get and put', 'Evict the tail when over capacity', 'Dummy head and tail simplify edge cases']],
  ['Merge K Sorted Lists', 'Collect everything and sort: O(N log N).', 'Min-heap of the k current heads, pop the smallest, push its next; or merge pairs by divide and conquer.', 'O(N log k)', ['Heap of heads', 'Pop smallest, push its next', 'Divide and conquer is an alternative']],
  ['Reverse Nodes In K Group', 'Copy to an array and reverse chunks.', 'Reverse one group at a time in place, keeping the previous group tail and the next group head; leave a short tail untouched.', 'O(n) time, O(1) space', ['Check that k nodes exist first', 'Reverse the group in place', 'Reconnect the previous tail and the next head']],

  ['Valid Parentheses', 'Repeatedly remove matching pairs: O(n^2).', 'Push openers; a closer must match the top; the stack must be empty at the end.', 'O(n) time, O(n) space', ['Stack of openers', 'Closer must match the top', 'Empty stack at the end']],
  ['Min Stack', 'Scan the stack for the minimum on each call: O(n).', 'Store (value, current min) pairs, or keep a second stack of minima.', 'O(1) per operation', ['Each entry knows the min so far', 'Pop removes both', 'getMin is the top min']],
  ['Evaluate Reverse Polish Notation', 'Rebuild the expression with brackets.', 'Push numbers; on an operator pop two (mind operand order), compute, push the result.', 'O(n) time and space', ['Stack of numbers', 'Second popped is the left operand', 'Division truncates toward zero']],
  ['Daily Temperatures', 'For each day scan forward: O(n^2).', 'Monotonic decreasing stack of indexes; a warmer day pops and fills the waiting days.', 'O(n) time, O(n) space', ['Stack of indexes', 'Pop while the new temperature is higher', 'Answer is the index difference']],
  ['Car Fleet', 'Simulate the cars moving.', 'Sort by position from the closest to target; compute arrival times; a slower car ahead blocks the cars behind, so count a new fleet when a time is larger than the one on the stack.', 'O(n log n)', ['Sort by position descending', 'Time to target = (target - pos) / speed', 'New fleet when a car cannot catch the one ahead']],
  ['Largest Rectangle In Histogram', 'Expand from every bar: O(n^2).', 'Monotonic increasing stack of (start index, height); when a shorter bar arrives pop and compute areas.', 'O(n) time, O(n) space', ['Stack of (start, height)', 'Pop taller bars and compute their area', 'Flush the stack at the end']],
];

const cards = [];
D.forEach(([title, brute, key, cx, points], i) => {
  const p = bySlugTitle.get(title);
  if (!p) throw new Error('No problem found for title: ' + title);
  cards.push({ id: 'c-' + p.slug, track: 'dsa', kind: 'recall', problemId: p.id, title, topic: p.topic, order: p.order, difficulty: p.difficulty, url: p.url, brute, key, complexity: cx, points });
});

// Pattern notes: sections 1..6 of the notes file, hidden behind a button in the app.
const notes = fs.readFileSync('../notes_solved_patterns.md', 'utf8');
const sections = notes.split(/\n## /).slice(1);
const topicMap = { 'Arrays and Hashing': 'Arrays & Hashing', 'Two Pointers': 'Two Pointers', 'Sliding Window': 'Sliding Window', 'Binary Search': 'Binary Search', 'Stack': 'Stack', 'Linked List': 'Linked List' };
const patterns = {};
for (const sec of sections) {
  const head = sec.split('\n')[0].replace(/^\d+\.\s*/, '').trim();
  const topic = topicMap[head];
  if (!topic) continue;
  patterns[topic] = { title: head, text: sec.split('\n').slice(1).join('\n').split('\n---')[0].trim() };
}
fs.writeFileSync('content/dsa-cards.json', JSON.stringify({ version: 1, cards, patterns }, null, 1));
console.log(cards.length + ' cards; patterns: ' + Object.keys(patterns).join(', '));
