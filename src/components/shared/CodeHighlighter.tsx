import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter"
import { dracula } from "react-syntax-highlighter/dist/esm/styles/prism"
import python from "react-syntax-highlighter/dist/esm/languages/prism/python"
import javascript from "react-syntax-highlighter/dist/esm/languages/prism/javascript"
import typescript from "react-syntax-highlighter/dist/esm/languages/prism/typescript"
import java from "react-syntax-highlighter/dist/esm/languages/prism/java"
import go from "react-syntax-highlighter/dist/esm/languages/prism/go"
import cpp from "react-syntax-highlighter/dist/esm/languages/prism/cpp"
import swift from "react-syntax-highlighter/dist/esm/languages/prism/swift"
import kotlin from "react-syntax-highlighter/dist/esm/languages/prism/kotlin"
import ruby from "react-syntax-highlighter/dist/esm/languages/prism/ruby"
import sql from "react-syntax-highlighter/dist/esm/languages/prism/sql"
import r from "react-syntax-highlighter/dist/esm/languages/prism/r"
import csharp from "react-syntax-highlighter/dist/esm/languages/prism/csharp"

SyntaxHighlighter.registerLanguage("python", python)
SyntaxHighlighter.registerLanguage("javascript", javascript)
SyntaxHighlighter.registerLanguage("typescript", typescript)
SyntaxHighlighter.registerLanguage("java", java)
SyntaxHighlighter.registerLanguage("go", go)
SyntaxHighlighter.registerLanguage("golang", go)
SyntaxHighlighter.registerLanguage("cpp", cpp)
SyntaxHighlighter.registerLanguage("swift", swift)
SyntaxHighlighter.registerLanguage("kotlin", kotlin)
SyntaxHighlighter.registerLanguage("ruby", ruby)
SyntaxHighlighter.registerLanguage("sql", sql)
SyntaxHighlighter.registerLanguage("r", r)
SyntaxHighlighter.registerLanguage("csharp", csharp)

export { SyntaxHighlighter, dracula }
