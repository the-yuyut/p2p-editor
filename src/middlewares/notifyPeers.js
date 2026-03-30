export default (peers, userId) => {
  return () => next => action => {
    const result = next(action)

    if (action.type === 'SET_DISPLAY_NAME' && action.userId === userId) {
      peers.forEach((peer) => peer.send(action))
    }

    return result
  }
}
