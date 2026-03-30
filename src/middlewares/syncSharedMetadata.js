export default (sharedDocument) => {
  return () => next => action => {
    const result = next(action)

    if (action.type === 'SELECT_EDITOR_LANGUAGE') {
      sharedDocument.setLanguageId(action.languageId)
    }

    return result
  }
}
