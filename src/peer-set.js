import EventEmitter from 'events'

class PeerSet extends EventEmitter {

    constructor() {
        super()
        this.peers = new Set()
    }

    add(peer) {
        this.peers.add(peer)
    }

    remove(peerOrId) {
        if (typeof peerOrId !== 'string') {
            this.peers.delete(peerOrId)
            return
        }

        this.peers.forEach((peer) => {
            if (peer.id === peerOrId) {
                this.peers.delete(peer)
            }
        })
    }

    forEach(callback) {
        this.peers.forEach(callback)
    }
}

export default PeerSet
