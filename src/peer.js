import debugLog from './debug-log'

class Peer {
    constructor(id, connection) {
        this.id = id
        this.connection = connection
    }

    subscribe(fn) {
        if (!this.connection) {
            return
        }

        this.connection.on('data', (data) => {
            const serializedData = typeof data === 'string' ? data : new TextDecoder().decode(data)
            const message = JSON.parse(serializedData)

            debugLog('peer:message:received', {
                remotePeerId: this.id,
                messageType: message.type,
                bytes: serializedData.length
            })

            fn(message)
        })
    }

    send(data) {
        if (!this.connection || this.connection.destroyed) {
            return
        }

        const serializedData = JSON.stringify(data)

        debugLog('peer:message:send', {
            remotePeerId: this.id,
            messageType: data.type,
            bytes: serializedData.length
        })

        this.connection.send(serializedData)
    }
}

export default Peer
