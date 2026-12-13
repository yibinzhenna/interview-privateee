import { app } from "electron"
import path from "node:path"

/**
 * Where settings, history, and screenshots are kept. INTERVIEW_CODER_DATA_DIR
 * moves them, so tests never touch a real profile. Import this before any
 * module that reads app.getPath("userData").
 */
export const dataDir = process.env.INTERVIEW_CODER_DATA_DIR
  ? path.resolve(process.env.INTERVIEW_CODER_DATA_DIR)
  : null

if (dataDir) app.setPath("userData", dataDir)
