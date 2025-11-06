pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract GiftCardMarketplace is ZamaEthereumConfig {
    struct GiftCard {
        euint32 encryptedCardNumber;
        euint32 encryptedFaceValue;
        uint256 publicDiscount;
        address seller;
        bool isAvailable;
        uint256 listTimestamp;
    }

    struct Trade {
        string cardId;
        address buyer;
        uint256 tradeTimestamp;
        uint256 purchasePrice;
    }

    mapping(string => GiftCard) public giftCards;
    mapping(string => Trade[]) public cardTradeHistory;
    string[] public cardIds;

    event CardListed(string indexed cardId, address indexed seller, uint256 discount);
    event CardSold(string indexed cardId, address indexed buyer, uint256 price);

    constructor() ZamaEthereumConfig() {}

    function listCard(
        string calldata cardId,
        externalEuint32 encryptedCardNumber,
        externalEuint32 encryptedFaceValue,
        bytes calldata cardProof,
        bytes calldata valueProof,
        uint256 discount
    ) external {
        require(bytes(giftCards[cardId].seller).length == 0, "Card already listed");
        require(discount <= 100, "Invalid discount value");

        euint32 encryptedCard = FHE.fromExternal(encryptedCardNumber, cardProof);
        euint32 encryptedValue = FHE.fromExternal(encryptedFaceValue, valueProof);

        require(FHE.isInitialized(encryptedCard), "Invalid encrypted card number");
        require(FHE.isInitialized(encryptedValue), "Invalid encrypted face value");

        giftCards[cardId] = GiftCard({
            encryptedCardNumber: encryptedCard,
            encryptedFaceValue: encryptedValue,
            publicDiscount: discount,
            seller: msg.sender,
            isAvailable: true,
            listTimestamp: block.timestamp
        });

        FHE.allowThis(giftCards[cardId].encryptedCardNumber);
        FHE.allowThis(giftCards[cardId].encryptedFaceValue);

        cardIds.push(cardId);
        emit CardListed(cardId, msg.sender, discount);
    }

    function buyCard(
        string calldata cardId,
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external payable {
        GiftCard storage card = giftCards[cardId];
        require(bytes(card.seller).length > 0, "Card not found");
        require(card.isAvailable, "Card not available");
        require(msg.value > 0, "Invalid payment amount");

        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(card.encryptedFaceValue);

        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        uint32 faceValue = abi.decode(abiEncodedClearValue, (uint32));

        uint256 discountedPrice = (uint256(faceValue) * (100 - card.publicDiscount)) / 100;
        require(msg.value >= discountedPrice, "Insufficient payment");

        payable(card.seller).transfer(msg.value);
        card.isAvailable = false;

        cardTradeHistory[cardId].push(Trade({
            cardId: cardId,
            buyer: msg.sender,
            tradeTimestamp: block.timestamp,
            purchasePrice: msg.value
        }));

        emit CardSold(cardId, msg.sender, msg.value);
    }

    function getCardDetails(string calldata cardId) external view returns (
        euint32 encryptedCardNumber,
        euint32 encryptedFaceValue,
        uint256 publicDiscount,
        address seller,
        bool isAvailable,
        uint256 listTimestamp
    ) {
        GiftCard storage card = giftCards[cardId];
        require(bytes(card.seller).length > 0, "Card not found");

        return (
            card.encryptedCardNumber,
            card.encryptedFaceValue,
            card.publicDiscount,
            card.seller,
            card.isAvailable,
            card.listTimestamp
        );
    }

    function getCardTradeHistory(string calldata cardId) external view returns (
        address[] memory buyers,
        uint256[] memory tradeTimestamps,
        uint256[] memory purchasePrices
    ) {
        Trade[] storage trades = cardTradeHistory[cardId];
        uint256 tradeCount = trades.length;

        address[] memory _buyers = new address[](tradeCount);
        uint256[] memory _timestamps = new uint256[](tradeCount);
        uint256[] memory _prices = new uint256[](tradeCount);

        for (uint256 i = 0; i < tradeCount; i++) {
            _buyers[i] = trades[i].buyer;
            _timestamps[i] = trades[i].tradeTimestamp;
            _prices[i] = trades[i].purchasePrice;
        }

        return (_buyers, _timestamps, _prices);
    }

    function getAllCardIds() external view returns (string[] memory) {
        return cardIds;
    }

    function withdrawListing(string calldata cardId) external {
        GiftCard storage card = giftCards[cardId];
        require(bytes(card.seller).length > 0, "Card not found");
        require(card.seller == msg.sender, "Only seller can withdraw");
        require(card.isAvailable, "Card already sold");

        delete giftCards[cardId];
        // Note: This doesn't remove from cardIds array to preserve history
    }
}


